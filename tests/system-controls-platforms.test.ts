import {expect,test} from "bun:test";
import {EventEmitter} from "node:events";
import {PassThrough} from "node:stream";
import {readFile} from "node:fs/promises";
import {execFileSync} from "node:child_process";
import {createSystemControls,systemHelperCommand} from "../desktop/system-controls.js";
import {systemActionCommand,systemCapabilities,systemVolumeValue} from "../src/system-controls";
import {MpvPlayer} from "../desktop/mpv.js";

function helper() { const child=Object.assign(new EventEmitter(),{stdin:new PassThrough(),stdout:new PassThrough(),stderr:new PassThrough(),exitCode:null,signalCode:null}); child.kill=()=>{child.exitCode=0;child.emit("exit",0);return true;};return child; }
const state={currentId:"book",items:[{id:"book",name:"A title"}],loading:false,paused:false,time:30,duration:90,speed:1.25,volume:70,backward:15,forward:30};
const capabilities={media:true,shortcuts:"portal",screenLock:true,displayPower:false,activity:true};

test("platform helper launch keeps Python code bundled and macOS helper beside its host",()=>{
 const linux=systemHelperCommand("linux",{which:()=>"/usr/bin/python3"});expect(linux[0]).toBe("/usr/bin/python3");expect(linux[1].slice(0,2)).toEqual(["-I","-c"]);expect(linux[1][2]).toContain("org.mpris.MediaPlayer2.Player");
 expect(()=>systemHelperCommand("linux",{which:()=>null})).toThrow("linux-dependencies");
 const packed=systemHelperCommand("darwin",{executable:"/package/ShravanamHost",exists:path=>path.endsWith("ShravanamSystemControls")});expect(packed[0]).toEndWith("ShravanamSystemControls");expect(packed[1]).toEqual([]);
 const development=systemHelperCommand("darwin",{executable:"/bin/bun",sourceRoot:"/source/native",exists:path=>path.endsWith("SystemControls.swift")||path==="/usr/bin/swift"});expect(development[0]).toBe("/usr/bin/swift");expect(development[1][0]).toEndWith("SystemControls.swift");
 expect(()=>systemHelperCommand("darwin",{exists:()=>false})).toThrow("mac-helper");
});

test("shared system mappings validate relative seek, capabilities and media volume",()=>{
 expect(systemActionCommand({action:"seek-relative",offset:-100},state)).toEqual({type:"seek",time:0});expect(systemActionCommand({action:"seek-relative",offset:100},state)).toEqual({type:"seek",time:90});expect(systemActionCommand({action:"seek-relative",offset:NaN},state)).toBeNull();
 expect(systemCapabilities(capabilities)).toEqual(capabilities);expect(systemCapabilities({...capabilities,screenLock:null})).toBeNull();expect(systemCapabilities({...capabilities,shortcuts:"guessed"})).toBeNull();
 for(const value of[0,35.5,100])expect(systemVolumeValue(value)).toBe(true);for(const value of[-1,101,Infinity,NaN,"70",null])expect(systemVolumeValue(value)).toBe(false);
});

test("Linux ready/configured keeps MPRIS usable after portal rejection and releases ownership on exit",async()=>{
 const child=helper(),owners:boolean[]=[],volumes:number[]=[],commands:unknown[]=[],sent:any[]=[];let opened=0;
 child.stdin.on("data",chunk=>{for(const line of chunk.toString().trim().split("\n"))sent.push(JSON.parse(line));});
 const controls=createSystemControls({getPlaybackState:()=>state,command:value=>commands.push(value),onMediaOwner:value=>owners.push(value),onVolume:value=>volumes.push(value),openWindow:()=>{opened++},shortcuts:[{action:"toggle",key:"Ctrl+Alt+Space"}]},{platform:"linux",spawnProcess:()=>child,helperOptions:{which:()=>"python3"}});
 const receive=(value:unknown)=>child.stdout.write(JSON.stringify(value)+"\n");
 try{
  receive({type:"ready",capabilities});receive({type:"configured",shortcuts:[],cause:"portal"});await controls.ready();await new Promise(resolve=>setTimeout(resolve,0));
  expect(controls.snapshot().available).toBe(true);expect(controls.snapshot().capabilities).toEqual(capabilities);expect(controls.snapshot().error).toContain("portal");expect(owners).toEqual([true]);expect(sent.some(message=>message.type==="state"&&message.volume===70&&message.id==="book")).toBe(true);
  receive({type:"action",action:"volume",value:45});receive({type:"action",action:"volume",value:Infinity});receive({type:"action",action:"open"});receive({type:"action",action:"seek-relative",offset:-8});await new Promise(resolve=>setTimeout(resolve,0));
  expect(volumes).toEqual([45]);expect(opened).toBe(1);expect(commands).toContainEqual({type:"seek",time:22});
  receive({type:"device",sessionLocked:true,displayOff:null});expect(controls.screenLocked()).toBeUndefined();receive({type:"device",sessionLocked:true,displayOff:true});expect(controls.screenLocked()).toBe(true);
  child.exitCode=0;child.emit("exit",0);await Promise.resolve();expect(controls.snapshot().available).toBe(false);expect(controls.screenLocked()).toBeUndefined();expect(owners).toEqual([true,false]);
 }finally{controls.terminate();}
});

test("mpv yields only its process-local media keys and restores the prior option",async()=>{
 const player=new MpvPlayer("fixture",()=>{}),requests:any[]=[];player.backend="mpv";player.socket={destroyed:false};player.request=async value=>{requests.push(value);return true;};
 await player.setSystemMediaOwner(true,"darwin");await player.setSystemMediaOwner(false,"darwin");expect(requests).toEqual([["get_property","options/input-media-keys"],["set_property","options/input-media-keys",false],["set_property","options/input-media-keys",true]]);
 requests.length=0;player.backend="iina";await player.setSystemMediaOwner(true,"darwin");expect(requests).toEqual([]);player.backend="mpv";await player.setSystemMediaOwner(true,"win32");expect(requests).toEqual([]);
});

test("native source uses public media APIs, read-only device state and user-approved shortcut registration",async()=>{
 const swift=await readFile("native/macos/SystemControls.swift","utf8"),linux=await readFile("native/linux/system-controls.py","utf8");
 for(const name of["MPRemoteCommandCenter","MPNowPlayingInfoCenter","RegisterEventHotKey","CGDisplayIsAsleep","AudioObjectAddPropertyListenerBlock"])expect(swift).toContain(name);
 expect(swift).toContain('"sessionLocked": NSNull()');expect(swift).not.toContain("CGSSessionScreenIsLocked");expect(swift).not.toContain("CGEvent.tapCreate");
 const mpv=await readFile("desktop/mpv.js","utf8");expect(mpv).toContain('"-useMediaKeys", "NO"');expect(mpv).toContain('"-useAppleRemote", "NO"');
 for(const name of["LockedHint","DPMSInfo","PowerSaveMode","XGrabKey","CreateSession","BindShortcuts","org.freedesktop.host.portal.Registry","session == self.portal_session"])expect(linux).toContain(name);
 for(const name of["SetLockedHint","DPMSForceLevel","xinput","xdotool"])expect(linux).not.toContain(name);
});

test("Linux MPRIS validates track identity and portal subscribes before the response",()=>{
 const python=Bun.which("python")??Bun.which("python3");if(!python)return;
 const fixture=String.raw`
import runpy,sys,types
class Variant:
 def __init__(self,signature,value): self.value=value
 def unpack(self): return self.value
 def __eq__(self,other): return isinstance(other,Variant) and self.value==other.value
gi=types.ModuleType('gi');gi.require_version=lambda *args:None
glib=types.SimpleNamespace(Variant=Variant,VariantType=types.SimpleNamespace(new=lambda value:value),Error=RuntimeError,timeout_add_seconds=lambda *args:None)
gio=types.SimpleNamespace(DBusSignalFlags=types.SimpleNamespace(NONE=0),DBusCallFlags=types.SimpleNamespace(NONE=0))
sys.modules['gi']=gi;sys.modules['gi.repository']=types.SimpleNamespace(Gio=gio,GLib=glib)
loaded=runpy.run_path('native/linux/system-controls.py',run_name='fixture')
helper=loaded['Helper'].__new__(loaded['Helper']);helper.media_enabled=True;helper.state={'available':True,'id':'private source','title':'Book','position':4,'duration':90,'speed':1,'volume':60,'volumeSupported':True,'paused':False}
actions=[];helper.action=lambda action,**values:actions.append((action,values))
class Invocation:
 def return_value(self,value): self.value=value
 def return_dbus_error(self,*values): self.error=values
def call(method,values):
 invocation=Invocation();helper.method(None,None,None,loaded['PLAYER'],method,Variant('',values),invocation,None);return invocation
call('Seek',(-3000000,));assert actions[-1]==('seek-relative',{'offset':-3})
before=len(actions);call('SetPosition',('/wrong',12000000));assert len(actions)==before
call('SetPosition',(helper.track(),12000000));assert actions[-1]==('seek',{'position':12})
call('Play',());assert actions[-1][0]=='play'
assert hasattr(call('OpenUri',('file:///secret',)),'error')
assert helper.set_property(None,None,None,loaded['PLAYER'],'Volume',Variant('d',2),None);assert actions[-1]==('volume',{'value':100})
assert not helper.set_property(None,None,None,loaded['PLAYER'],'Rate',Variant('d',float('nan')),None)
assert not helper.set_property(None,None,None,loaded['PLAYER'],'Rate',Variant('d',4),None)
assert set(helper.properties(loaded['PLAYER'])['Metadata'].unpack())=={'mpris:trackid','xesam:title','mpris:length'}
assert 'private source' not in helper.track()
helper.media_enabled=False;before=len(actions);assert hasattr(call('Play',()),'error');assert len(actions)==before
assert not helper.set_property(None,None,None,loaded['PLAYER'],'Volume',Variant('d',0.5),None)
assert helper.properties(loaded['PLAYER'])['Metadata'].unpack()=={}
helper.media_enabled=True
class Connection:
 def __init__(self): self.steps=[];self.signals=[]
 def emit_signal(self,*args): self.signals.append(args)
 def get_unique_name(self): return ':1.4'
 def signal_subscribe(self,*args): self.steps.append('subscribe');self.response=args[-1];return 17
 def signal_unsubscribe(self,number): assert number==17;self.steps.append('unsubscribe')
 def call(self,*args): self.steps.append('call');self.returned=args[-1]
 def call_finish(self,result): return Variant('(o)',('/org/freedesktop/portal/desktop/request/1_4/example',))
connection=Connection();helper.connection=connection
helper.update(dict(helper.state,position=17));assert all('Position' not in signal[-1].unpack()[1] for signal in connection.signals if signal[3]=='PropertiesChanged')
answers=[];helper.portal_request('CreateSession',Variant('',()),'example',answers.append)
assert connection.steps==['subscribe','call']
connection.returned(connection,None,None)
connection.response(connection,None,None,None,None,Variant('',(0,{'session_handle':'/session'})),None)
assert answers==[{'session_handle':'/session'}];assert connection.steps[-1]=='unsubscribe'
helper.portal_session='/session';helper.shortcuts=[{'action':'toggle'}]
before=len(actions);helper.portal_activated(None,None,None,None,None,Variant('',('/foreign','toggle',0,{})),None);assert len(actions)==before
helper.portal_activated(None,None,None,None,None,Variant('',('/session','toggle',0,{})),None);assert actions[-1][0]=='toggle'
helper.closed=False;helper.portal_session=None;helper.portal_sequence=0;helper.portal_generation=0;helper.shortcuts=[];helper.capabilities={'shortcuts':'portal'}
connection.call_sync=lambda *args:None
pending=[];helper.portal_request=lambda method,parameters,token,callback:pending.append(callback)
helper.setup_portal();assert not pending
helper.shortcuts=[{'action':'toggle','virtualKey':80,'modifiers':3}]
helper.setup_portal();helper.setup_portal()
pending[0]({'session_handle':'/stale'});assert helper.portal_session is None
pending[1]({'session_handle':'/current'});assert helper.portal_session=='/current'
helper.portal_session_closed(None,None,'/stale',None,None,None,None);assert helper.portal_session=='/current'
helper.portal_session_closed(None,None,'/current',None,None,None,None);assert helper.portal_session is None;assert helper.capabilities['shortcuts']=='none'
x11=loaded['X11'].__new__(loaded['X11']);x11.display=None;assert x11.display_off() is None
print('MPRIS and portal protocol passed')
`;
 expect(execFileSync(python,["-c",fixture],{encoding:"utf8",timeout:10000,windowsHide:true})).toContain("MPRIS and portal protocol passed");
});
