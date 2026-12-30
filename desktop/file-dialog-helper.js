// The second process of the Windows file chooser when Bun runs the source. The compiled program starts itself with --file-dialog-helper instead.
import { runFileDialogHelper } from "@karatala/karatala-ts/file-dialog/windows";

await runFileDialogHelper();
