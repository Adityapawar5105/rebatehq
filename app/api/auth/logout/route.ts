import { cookies } from "next/headers";
import { readTextLimited } from "@/lib/request";
import { seeOther } from "@/lib/see-other";
import { createSupabaseServerClient } from "@/lib/supabase/server";
export const runtime="nodejs";
/** Signs out of this browser, or of every device when the form asks for it (PR 2.2; until then every sign-out was everywhere). This
 *  browser's cookies always go, also when the sign-in service cannot be reached; if the other devices could not be signed out, the
 *  sign-in page says so. */
export async function POST(request:Request){
 const everywhere=new URLSearchParams(await readTextLimited(request,1024).catch(()=>"")).get("everywhere")==="yes",cookieStore=await cookies(),supabase=await createSupabaseServerClient();
 const failed=await supabase.auth.signOut({scope:everywhere?"global":"local"}).then(r=>Boolean(r.error),()=>true);
 for(const {name} of cookieStore.getAll())if(/^sb-.+-auth-token/.test(name))cookieStore.delete(name);
 cookieStore.delete("md-tenant");cookieStore.delete("md-dev-impersonation");return seeOther(everywhere&&failed?"/login?error=everywhere":"/login");
}
