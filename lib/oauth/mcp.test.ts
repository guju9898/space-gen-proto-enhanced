// Run: pnpm exec tsx --test lib/oauth/mcp.test.ts
import assert from "node:assert/strict"
import { createHash } from "crypto"
import { describe, it } from "node:test"
import {
  authorizationServerMetadata,
  isAllowedRedirectUri,
  mcpResourceUrl,
  protectedResourceMetadata,
  verifyPkce,
  wwwAuthenticate,
  issuerFromRequest,
  normalizeScope,
  OAuthError,
} from "@/lib/oauth/mcp"

describe("MCP OAuth discovery", () => {
  it("canonicalizes the production host and advertises PKCE plus registration", () => {
    const request = new Request("https://renderspace.ai/api/mcp", {
      headers: { "x-forwarded-host": "renderspace.ai", "x-forwarded-proto": "https" },
    })
    const issuer = issuerFromRequest(request)
    assert.equal(issuer, "https://www.renderspace.ai")
    const resource = protectedResourceMetadata(issuer)
    assert.equal(resource.resource, "https://www.renderspace.ai/api/mcp")
    assert.deepEqual(resource.authorization_servers, [issuer])
    const server = authorizationServerMetadata(issuer)
    assert.equal(server.registration_endpoint, "https://www.renderspace.ai/oauth/register")
    assert.deepEqual(server.code_challenge_methods_supported, ["S256"])
    assert.equal(wwwAuthenticate(issuer), `Bearer realm="Renderspace", resource_metadata="${issuer}/.well-known/oauth-protected-resource"`)
    assert.equal(mcpResourceUrl(issuer), resource.resource)
  })

  it("accepts https and loopback redirects, and verifies S256 PKCE", () => {
    assert.equal(isAllowedRedirectUri("https://claude.ai/api/mcp/auth_callback"), true)
    assert.equal(isAllowedRedirectUri("http://127.0.0.1:6274/oauth/callback"), true)
    assert.equal(isAllowedRedirectUri("http://localhost:3000/callback"), true)
    assert.equal(isAllowedRedirectUri("http://evil.example/callback"), false)
    assert.equal(isAllowedRedirectUri("https://claude.ai/callback#frag"), false)

    const verifier = "a".repeat(43)
    const challenge = createHash("sha256").update(verifier).digest("base64url")
    assert.equal(verifyPkce(verifier, challenge), true)
    assert.equal(verifyPkce(verifier, "plain-challenge"), false)
    assert.equal(verifyPkce("short", challenge), false)
    assert.equal(normalizeScope(""), "renderspace:use")
    assert.throws(() => normalizeScope("admin"), OAuthError)
  })
})
