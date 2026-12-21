/**
 * RSS discovery runs as stories when the GitHub repository variable
 * RSS_TOPICS is "stories"; anything else keeps the keyword path. Removing
 * the variable switches back on the next run.
 */
export function isStoriesEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.RSS_TOPICS === 'stories';
}
