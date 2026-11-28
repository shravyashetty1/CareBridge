// Safety guard for scripts that use the service_role key.
// Those scripts bypass every security rule, so they must only run against
// LOCAL Supabase, unless the person running them passes --dev-cloud on purpose.

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

export function assertSafeSupabaseUrl(
  rawUrl: string | undefined,
  allowDevCloud = false
): string {
  if (!rawUrl) {
    throw new Error("SUPABASE_URL is missing. Set it in scripts/.env");
  }

  let host: string;
  try {
    // Parse the URL instead of checking the start of the text, so tricks like
    // "http://127.0.0.1.evil.com" or "http://localhost@evil.com" do not pass.
    host = new URL(rawUrl).hostname;
  } catch {
    throw new Error("SUPABASE_URL is not a valid URL");
  }

  const isLocal = LOCAL_HOSTS.has(host);
  if (!isLocal && !allowDevCloud) {
    throw new Error(
      `Refusing to run against ${host}. This script uses the service_role key and ` +
        `only runs on local Supabase. Add --dev-cloud ONLY for the shared dev project.`
    );
  }
  return rawUrl;
}