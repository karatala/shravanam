const writers = new Set<() => Promise<void>>();
export function registerApplicationWriter(write: () => Promise<void>) { writers.add(write); return () => { writers.delete(write); }; }
export async function flushApplicationWrites() { for (const write of [...writers]) await write(); }
