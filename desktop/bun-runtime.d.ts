// Types for the part of the Bun runtime that the desktop host uses. The project has no Bun type package.
// Add a member here only when host code starts to use it, with the signature from the Bun documentation.

interface BunHostFile extends Blob {
  exists(): Promise<boolean>;
  json(): Promise<unknown>;
}

interface BunHostServer {
  readonly port: number;
  stop(closeActiveConnections?: boolean): Promise<void>;
}

interface BunHostServeOptions {
  hostname?: string;
  port?: number;
  maxRequestBodySize?: number;
  idleTimeout?: number;
  fetch(request: Request): Response | Promise<Response>;
}

declare const Bun: {
  readonly argv: string[];
  which(command: string): string | null;
  file(path: string): BunHostFile;
  serve(options: BunHostServeOptions): BunHostServer;
};

declare module "bun:ffi" {
  export const FFIType: { readonly ptr: number; readonly u32: number; readonly i32: number };
  type Pointer = number | NodeJS.TypedArray | null;
  interface Library {
    symbols: Record<string, (...values: Pointer[]) => number>;
    close(): void;
  }
  export function dlopen(name: string, symbols: Record<string, { args: number[]; returns: number }>): Library;
  export function ptr(view: NodeJS.TypedArray): number;
  export function toArrayBuffer(address: number, byteOffset?: number, byteLength?: number): ArrayBuffer;
}

// Helper scripts that Bun imports as text.
declare module "*.ps1" { const text: string; export default text; }
declare module "*.py" { const text: string; export default text; }
