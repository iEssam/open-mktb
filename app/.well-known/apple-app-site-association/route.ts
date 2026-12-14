export async function GET() {
  if (process.env.NEXT_PUBLIC_SELF_HOSTED === "1" && !process.env.IOS_APP_ID) return new Response(null, { status: 404 });
  const appID = process.env.IOS_APP_ID;
  if (!appID || !/^[A-Z0-9]{10}(?:\.[A-Za-z0-9-]+){2,}$/.test(appID)) {
    return Response.json({error:"ios-association-not-configured"},{status:503,headers:{"Cache-Control":"no-store"}});
  }
  return Response.json({applinks:{details:[{appIDs:[appID],components:[{"/":"/auth/accept",comment:"Invitation and recovery links"}]}]}},{headers:{"Cache-Control":"public, max-age=3600"}});
}
