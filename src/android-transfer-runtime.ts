import { transferQueueDispatch, validTransferUserCommand } from "./transfer-queue";

Object.assign(globalThis, { shravanamTransferQueue: transferQueueDispatch, shravanamTransferUserCommand: (text: string) => JSON.stringify({ valid: validTransferUserCommand(JSON.parse(text)) }) });
