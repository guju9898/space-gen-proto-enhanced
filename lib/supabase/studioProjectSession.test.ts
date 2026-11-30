// Run: pnpm exec tsx --test lib/supabase/studioProjectSession.test.ts
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { NextRequest } from "next/server"
import type { SupabaseClient } from "@supabase/supabase-js"
import { proxy } from "@/proxy"
import { studioSignedOutRedirect } from "@/app/studio/layout"
import { renameProject } from "@/app/studio/projects/actions"
import ProjectDetailPage from "@/app/studio/projects/[projectId]/page"
import { applyServerCookieWrites } from "@/lib/supabase/serverCookies"
import { setSupabaseServerClientForTests } from "@/lib/supabase/server"

const PROJECT_ID = "proj-1"

function refreshingProxyClient() {
  return ((_url: string, _key: string, opts: {
    cookies: {
      getAll: () => { name: string; value: string }[]
      setAll: (cookies: { name: string; value: string; options?: object }[]) => void
    }
  }) => ({
    auth: {
      async getUser() {
        const existing = opts.cookies.getAll()
        assert.equal(existing.find((cookie) => cookie.name === "sb-access-token")?.value, "expired")
        assert.equal(existing.find((cookie) => cookie.name === "sb-refresh-token")?.value, "valid-refresh")
        opts.cookies.setAll([
          { name: "sb-access-token", value: "fresh-access", options: { path: "/" } },
          { name: "sb-refresh-token", value: "fresh-refresh", options: { path: "/" } },
        ])
        return { data: { user: { id: "user-1" } }, error: null }
      },
    },
  })) as unknown as typeof import("@supabase/ssr").createServerClient
}

function query(
  result: { data: unknown; error: null },
  onUpdate?: (payload: { name?: string }) => void
) {
  const api: {
    select: () => typeof api
    update: (payload: { name?: string }) => typeof api
    eq: () => typeof api
    order: () => Promise<{ data: unknown; error: null }>
    maybeSingle: () => Promise<{ data: unknown; error: null }>
    then: (
      resolve: (value: { data: unknown; error: null }) => void,
      reject?: (reason: unknown) => void
    ) => Promise<unknown>
  } = {
    select() {
      return api
    },
    update(payload) {
      onUpdate?.(payload)
      return api
    },
    eq() {
      return api
    },
    async order() {
      return result
    },
    async maybeSingle() {
      return result
    },
    then(resolve, reject) {
      return Promise.resolve(result).then(resolve, reject)
    },
  }
  return api
}

function pageClient(
  user: { id: string } | null,
  onGetUser?: () => void | Promise<void>,
  onUpdate?: (payload: { name?: string }) => void
) {
  const project = {
    id: PROJECT_ID,
    user_id: "user-1",
    name: "Landscape concept",
    project_type: "landscape",
    cover_image: null,
    share_slug: null,
    is_shared: false,
    presenting_on: null,
    created_at: "2026-11-12T00:00:00Z",
    updated_at: "2026-11-12T01:00:00Z",
  }
  const renders = [
    {
      id: "render-1",
      project_id: PROJECT_ID,
      user_id: "user-1",
      studio_type: "landscape",
      image_url: "https://example.com/1.png",
      thumbnail_url: null,
      source_image_url: null,
      prompt_summary: null,
      credits_used: 1,
      created_at: "2026-11-12T01:00:00Z",
    },
  ]
  return {
    auth: {
      async getUser() {
        await onGetUser?.()
        return { data: { user }, error: null }
      },
    },
    from(table: string) {
      if (table === "project_renders") return query({ data: renders, error: null })
      return query({ data: user ? project : null, error: null }, onUpdate)
    },
  } as unknown as SupabaseClient
}

function walk(node: unknown, visit: (el: { type?: unknown; props?: Record<string, unknown> }) => void) {
  if (!node || typeof node !== "object") return
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit)
    return
  }
  const el = node as { type?: unknown; props?: Record<string, unknown> }
  visit(el)
  if (el.props && "children" in el.props) walk(el.props.children, visit)
}

function pageState(element: unknown) {
  let projectName: string | undefined
  let notFound = false
  walk(element, (el) => {
    const project = el.props?.project as { name?: string } | undefined
    if (project?.name) projectName = project.name
    if (typeof el.type === "function" && el.type.name === "NotFound") notFound = true
  })
  return { projectName, notFound }
}

describe("studio project session", () => {
  it("renders /studio/projects/<id> after an expired access token is refreshed", async () => {
    const request = new NextRequest(
      "https://www.renderspace.ai/studio/projects/proj-1?demo=true",
      { headers: { cookie: "sb-access-token=expired; sb-refresh-token=valid-refresh" } }
    )
    const response = await proxy(request, { createClient: refreshingProxyClient() })
    assert.equal(response.cookies.get("sb-access-token")?.value, "fresh-access")
    assert.equal(response.cookies.get("sb-refresh-token")?.value, "fresh-refresh")
    assert.equal(request.cookies.get("sb-access-token")?.value, "fresh-access")
    assert.equal(response.cookies.get("renderspace_demo_mode")?.value, "1")

    let refreshAttempted = false
    setSupabaseServerClientForTests(
      pageClient({ id: "user-1" }, async () => {
        refreshAttempted = true
        await applyServerCookieWrites(
          {
            set() {
              throw new Error("Cookies can only be modified in a Server Action or Route Handler.")
            },
          },
          [{ name: "sb-access-token", value: "fresh-access", options: { path: "/" } }]
        )
      })
    )
    try {
      const element = await ProjectDetailPage({ params: Promise.resolve({ projectId: PROJECT_ID }) })
      const state = pageState(element)
      assert.equal(refreshAttempted, true)
      assert.equal(state.notFound, false)
      assert.equal(state.projectName, "Landscape concept")
    } finally {
      setSupabaseServerClientForTests(null)
    }
  })

  it("sends logged-out visitors to login and the project page shows NotFound", async () => {
    assert.equal(studioSignedOutRedirect(undefined), "/?login=1")

    setSupabaseServerClientForTests(pageClient(null))
    try {
      const element = await ProjectDetailPage({ params: Promise.resolve({ projectId: PROJECT_ID }) })
      const state = pageState(element)
      assert.equal(state.notFound, true)
      assert.equal(state.projectName, undefined)
    } finally {
      setSupabaseServerClientForTests(null)
    }
  })

  it("renameProject still sets cookies from a Server Action", async () => {
    const written: { name: string; value: string }[] = []
    let updatedName: string | undefined
    const client = pageClient({ id: "user-1" }, async () => {
      await applyServerCookieWrites(
        {
          set(name: string, value: string) {
            written.push({ name, value })
          },
        },
        [
          { name: "sb-access-token", value: "fresh-access", options: { path: "/" } },
          { name: "sb-refresh-token", value: "fresh-refresh", options: { path: "/" } },
        ]
      )
    }, (payload) => {
      updatedName = payload.name
    })

    setSupabaseServerClientForTests(client)
    try {
      try {
        const result = await renameProject(PROJECT_ID, "Renamed concept")
        assert.deepEqual(result, {})
      } catch (error) {
        // Outside a Next.js request, revalidatePath has no static generation store.
        // Auth, the cookie write, and the project update already ran.
        assert.match(String(error), /static generation store missing/)
      }
      assert.equal(updatedName, "Renamed concept")
      assert.deepEqual(written, [
        { name: "sb-access-token", value: "fresh-access" },
        { name: "sb-refresh-token", value: "fresh-refresh" },
      ])
    } finally {
      setSupabaseServerClientForTests(null)
    }
  })
})
