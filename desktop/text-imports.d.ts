// Helper scripts that the desktop host imports as text (`with { type: "text" }`). The Bun type package has no types for these file extensions.
declare module "*.ps1" { const text: string; export default text; }
declare module "*.py" { const text: string; export default text; }
