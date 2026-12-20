export default {
  fetch(request: Request) {
    const destination = request.headers.get("Sec-Fetch-Dest");
    if ((request.method !== "GET" && request.method !== "HEAD") || (destination && destination !== "document")) {
      return new Response(null, { status: 404 });
    }
    return Response.redirect(new URL("/", request.url), 302);
  },
};
