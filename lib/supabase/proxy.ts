import { getSupabaseEnvironment } from "./environment"
import { safeInviteReturnPath } from "@/lib/team"

import { createServerClient } from "@supabase/ssr"
import { NextResponse, type NextRequest } from "next/server"

// Set by the proxy when the onboarding status could not be read (review WORKSPACE-01). The
// onboarding page reads the same literal ("?status=unavailable").
const ONBOARDING_STATUS_PARAM = "status"
const ONBOARDING_STATUS_UNAVAILABLE = "unavailable"

export async function updateSession(request: NextRequest) {
  // GoTrue fetches this static template before sending email. It must not depend
  // on an Auth session or call back into the Auth service that requested it.
  if (request.nextUrl.pathname === "/auth/signup-confirmation.html") {
    return NextResponse.next({ request })
  }

  const { url, key } = getSupabaseEnvironment()
  let supabaseResponse = NextResponse.next({
    request,
  })

  const supabase = createServerClient(
    url,
    key,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          const previousCookies = supabaseResponse.cookies.getAll()
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({
            request,
          })
          previousCookies.forEach((cookie) => supabaseResponse.cookies.set(cookie))
          cookiesToSet.forEach(({ name, value, options }) => supabaseResponse.cookies.set(name, value, options))
        },
      },
    },
  )

  // IMPORTANT: Do not run any code between createServerClient and supabase.auth.getUser()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  function redirectWithCookies(pathname: string, dropOnboardingMarker = false) {
    const url = request.nextUrl.clone()
    url.pathname = pathname
    if (dropOnboardingMarker) url.searchParams.delete(ONBOARDING_STATUS_PARAM)
    const response = NextResponse.redirect(url)
    supabaseResponse.cookies.getAll().forEach((cookie) => response.cookies.set(cookie))
    return response
  }

  const pathname = request.nextUrl.pathname

  // F4 slice 1 (r02 D6-A): /invite/<token> is reachable signed out, signed in and before
  // onboarding; the page and the accept function decide everything. Routing only: the response
  // is never cached, indexed or sent as a referrer.
  if (pathname === "/invite" || pathname.startsWith("/invite/")) {
    supabaseResponse.headers.set("Cache-Control", "no-store")
    supabaseResponse.headers.set("X-Robots-Tag", "noindex")
    supabaseResponse.headers.set("Referrer-Policy", "no-referrer")
    return supabaseResponse
  }

  // Public routes that don't require authentication
  const publicRoutes = ["/auth/login", "/auth/signup", "/auth/signup-success", "/auth/error"]
  const isPublicRoute = publicRoutes.some((route) => pathname.startsWith(route))

  // A signed-in visitor sent to sign-in or sign-up from an invite goes back to that invite, never
  // to the dashboard or onboarding. Only an exact invite path is honoured.
  const inviteReturn = user && isPublicRoute && request.method === "GET"
    ? safeInviteReturnPath(request.nextUrl.searchParams.get("next"))
    : null
  if (inviteReturn) {
    const url = request.nextUrl.clone()
    url.pathname = inviteReturn
    url.search = ""
    const response = NextResponse.redirect(url)
    supabaseResponse.cookies.getAll().forEach((cookie) => response.cookies.set(cookie))
    return response
  }

  // Not authenticated
  if (!user) {
    if (isPublicRoute || pathname === "/") {
      return supabaseResponse
    }
    // Redirect to login, retaining any session-cookie clearing.
    return redirectWithCookies("/auth/login")
  }

  // Authenticated - check onboarding status
  const { data: onboardingStatus, error: onboardingError } = await supabase
    .from("onboarding_status")
    .select("completed, workspace_id")
    .eq("user_id", user.id)
    .single()

  // Review WORKSPACE-01: a failed read is not "no workspace". PGRST116 is PostgREST's "no row"
  // answer to .single(): only that (or no data) means first-time setup. Any other error leaves
  // the status unknown, and the onboarding page then offers Retry, never "Create your workspace".
  const onboardingUnavailable = Boolean(onboardingError) && onboardingError?.code !== "PGRST116"
  if (onboardingUnavailable && !isPublicRoute) {
    const marked = pathname.startsWith("/onboarding") &&
      request.nextUrl.searchParams.get(ONBOARDING_STATUS_PARAM) === ONBOARDING_STATUS_UNAVAILABLE
    // A server action POST is left to the action; routing changes only page requests.
    // Workspace pages are left to their own reads (Alberto, 2026-12-11): getCurrentWorkspaceId
    // rejects a failed read, so the page shows its unavailable state and Retry on the same URL.
    const workspacePage = pathname !== "/" && !pathname.startsWith("/onboarding")
    if (marked || request.method !== "GET" || workspacePage) return supabaseResponse
    const url = request.nextUrl.clone()
    url.pathname = "/onboarding"
    url.search = `?${ONBOARDING_STATUS_PARAM}=${ONBOARDING_STATUS_UNAVAILABLE}`
    const response = NextResponse.redirect(url)
    supabaseResponse.cookies.getAll().forEach((cookie) => response.cookies.set(cookie))
    return response
  }

  // A deleted workspace may leave completed=true with a null selection.
  // This is routing only: actions and RLS still enforce active membership.
  const onboardingCompleted =
    !onboardingError &&
    onboardingStatus?.completed === true &&
    typeof onboardingStatus.workspace_id === "string" &&
    onboardingStatus.workspace_id.length > 0

  // User not onboarded
  if (!onboardingCompleted && !onboardingUnavailable) {
    // The status read succeeded: a leftover "unavailable" marker is dropped, so true first-time
    // setup is shown as before.
    if (pathname.startsWith("/onboarding") && request.method === "GET" &&
      request.nextUrl.searchParams.has(ONBOARDING_STATUS_PARAM)) {
      return redirectWithCookies("/onboarding", true)
    }
    if (pathname.startsWith("/onboarding")) {
      return supabaseResponse
    }
    if (!isPublicRoute) {
      return redirectWithCookies("/onboarding")
    }
  }

  // User onboarded
  if (onboardingCompleted) {
    // Redirect away from onboarding
    if (pathname.startsWith("/onboarding")) {
      // The status read recovered: the Retry marker is not carried to the workspace.
      return redirectWithCookies("/dashboard", true)
    }
    // Redirect authenticated users away from auth pages and home
    if (isPublicRoute || pathname === "/") {
      return redirectWithCookies("/dashboard")
    }
  }

  return supabaseResponse
}
