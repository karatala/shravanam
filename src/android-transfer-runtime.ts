import { transferQueueDispatch, validTransferUserCommand } from "./transfer-queue";
import { downloadPreviewDispatch } from "./download-preview";

Object.assign(globalThis, { shravanamTransferQueue: transferQueueDispatch, shravanamDownloadPreview: downloadPreviewDispatch, shravanamTransferUserCommand: (text: string) => JSON.stringify({ valid: validTransferUserCommand(JSON.parse(text)) }) });
