import { describe, expect, it, vi } from "vitest";
import { JiraCloudProvider } from "../src/providers/jira-provider.js";

function providerWith(responses) {
  const fetchImpl = vi.fn(async () => {
    const { status = 200, body } = responses.shift();
    return new Response(JSON.stringify(body), { status });
  });
  return { fetchImpl, provider: new JiraCloudProvider({ clientId: "id", clientSecret: "s", fetchImpl }) };
}

describe("JiraCloudProvider webhooks", () => {
  it("registers a dynamic webhook filtered to the site's projects", async () => {
    const { fetchImpl, provider } = providerWith([
      { body: { values: [{ key: "BW" }, { key: "OPS" }] } },
      { body: { webhookRegistrationResult: [{ createdWebhookId: 1001 }] } },
    ]);

    const result = await provider.registerWebhook({
      cloudId: "cloud-1", accessToken: "token", url: "https://hooks.example.com/webhooks/jira/c1",
    });

    expect(result).toEqual({ id: "1001" });
    const [url, options] = fetchImpl.mock.calls[1];
    expect(url).toBe("https://api.atlassian.com/ex/jira/cloud-1/rest/api/3/webhook");
    expect(JSON.parse(options.body)).toEqual({
      url: "https://hooks.example.com/webhooks/jira/c1",
      webhooks: [{ events: ["jira:issue_updated"], jqlFilter: 'project IN ("BW", "OPS")' }],
    });
  });

  it("fails clearly when Jira rejects the registration or the site has no projects", async () => {
    const rejected = providerWith([
      { body: { values: [{ key: "BW" }] } },
      { body: { webhookRegistrationResult: [{ errors: ["Invalid JQL"] }] } },
    ]).provider;
    await expect(rejected.registerWebhook({ cloudId: "c", accessToken: "t", url: "https://x" }))
      .rejects.toMatchObject({ code: "JIRA_PROVIDER_ERROR" });

    const empty = providerWith([{ body: { values: [] } }]).provider;
    await expect(empty.registerWebhook({ cloudId: "c", accessToken: "t", url: "https://x" }))
      .rejects.toMatchObject({ code: "JIRA_PROJECT_REQUIRED" });
  });

  it("deletes webhooks by numeric id", async () => {
    const { fetchImpl, provider } = providerWith([{ status: 202, body: {} }]);

    await provider.unregisterWebhook({ cloudId: "cloud-1", accessToken: "t", webhookId: "1001" });

    const [url, options] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://api.atlassian.com/ex/jira/cloud-1/rest/api/3/webhook");
    expect(options.method).toBe("DELETE");
    expect(JSON.parse(options.body)).toEqual({ webhookIds: [1001] });
  });
});
