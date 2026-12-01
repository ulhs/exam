/* Supabase browser client. Keep only publishable/anon credentials in this file. */
const isLocalHost = ["localhost", "127.0.0.1"].includes(window.location.hostname);
const SUPABASE_URL = isLocalHost
    ? "http://127.0.0.1:54321"
    : "https://bwcqqpuvpwqxlkvzimtp.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = isLocalHost
    ? (window.SUPABASE_LOCAL_PUBLISHABLE_KEY ||
        localStorage.getItem("supabase_local_publishable_key") ||
        "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH")
    : "sb_publishable_JarbVJC7droQflqt-UmOyw_r7Cx0FqC";

const supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY
);

async function invokeSupabaseFunction(functionName, body) {
    const { data, error } = await supabaseClient.functions.invoke(functionName, {
        body
    });

    if (error) {
        let message = error.message || "Supabase request failed";
        if (error.context && typeof error.context.json === "function") {
            try {
                const responseBody = await error.context.json();
                if (responseBody && responseBody.error) message = responseBody.error;
            } catch (parseError) {
                // Keep the SDK error when the response is not JSON.
            }
        }
        throw new Error(message);
    }
    return data;
}
