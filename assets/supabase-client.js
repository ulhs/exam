/* Supabase browser client. Keep only publishable/anon credentials in this file. */
const SUPABASE_URL = "https://bwcqqpuvpwqxlkvzimtp.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_JarbVJC7droQflqt-UmOyw_r7Cx0FqC";

const supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_PUBLISHABLE_KEY
);

async function invokeSupabaseFunction(functionName, body) {
    const { data, error } = await supabaseClient.functions.invoke(functionName, {
        body
    });

    if (error) throw error;
    return data;
}
