import { Tabs } from '@base-ui/react/tabs';
import { CheckIcon, CopyIcon, ExternalLinkIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

type SetupClientKey = 'claude' | 'chatgpt' | 'cursor' | 'other';

const SETUP_CLIENTS: Array<{ key: SetupClientKey; label: string }> = [
  { key: 'claude', label: 'Claude' },
  { key: 'chatgpt', label: 'ChatGPT' },
  { key: 'cursor', label: 'Cursor' },
  { key: 'other', label: 'Other' },
];

const CHATGPT_MCP_DOCS_URL =
  'https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt';

function useCopyText() {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  async function copy(key: string, value: string, successMessage: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      timerRef.current = setTimeout(() => setCopiedKey(null), 2_000);
      toast.success(successMessage);
    } catch {
      toast.error('Could not copy to clipboard');
    }
  }

  return { copiedKey, copy };
}

export function McpSetupCard({
  mcpUrl,
  mcpEnabled,
}: {
  mcpUrl: string;
  mcpEnabled: boolean;
}) {
  const { copiedKey, copy } = useCopyText();

  const cursorConfig = JSON.stringify(
    {
      mcpServers: {
        everysub: {
          url: mcpUrl,
        },
      },
    },
    null,
    2,
  );
  const claudeCodeCommand = `claude mcp add --transport http everysub ${mcpUrl}`;

  return (
    <Card size="sm" className="gap-0 pb-0">
      <CardHeader className="border-b pb-(--card-spacing)">
        <CardTitle>Connect an MCP client</CardTitle>
        <CardDescription>
          Add the EverySub server URL in your AI client. Authorization happens
          through OAuth 2.1 — no API keys or tokens to manage.
        </CardDescription>
      </CardHeader>

      <CardContent className="flex flex-col gap-5 py-(--card-spacing)">
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">
            Server URL
          </span>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <code className="block h-9 min-w-0 flex-1 truncate rounded-lg border bg-muted/40 px-3 font-mono text-xs leading-9 text-foreground select-all">
              {mcpUrl}
            </code>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 shrink-0 self-start sm:self-auto"
              onClick={() => void copy('url', mcpUrl, 'Server URL copied')}
            >
              {copiedKey === 'url' ? (
                <CheckIcon data-icon="inline-start" />
              ) : (
                <CopyIcon data-icon="inline-start" />
              )}
              {copiedKey === 'url' ? 'Copied' : 'Copy URL'}
            </Button>
          </div>
          {!mcpEnabled ? (
            <p className="text-xs text-muted-foreground">
              Upgrade to Pro before authorizing a client at this endpoint.
            </p>
          ) : null}
        </div>

        <Tabs.Root
          defaultValue="claude"
          className="flex flex-col gap-3 border-t pt-4"
        >
          <Tabs.List
            aria-label="MCP client setup guides"
            className="inline-flex w-fit flex-wrap items-center gap-0.5 rounded-lg border bg-muted/60 p-0.5"
          >
            {SETUP_CLIENTS.map((client) => (
              <Tabs.Tab
                key={client.key}
                value={client.key}
                className="inline-flex h-7 cursor-pointer items-center rounded-md px-2.5 text-xs font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-active:bg-background data-active:text-foreground data-active:shadow-xs data-active:ring-1 data-active:ring-border"
              >
                {client.label}
              </Tabs.Tab>
            ))}
          </Tabs.List>

          <Tabs.Panel
            value="claude"
            className="rounded-lg border bg-muted/30 p-3.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <div className="flex flex-col gap-3">
              <ol className="list-decimal space-y-1.5 pl-4 text-muted-foreground">
                <li>
                  In Claude, open{' '}
                  <span className="font-medium text-foreground">
                    Settings → Connectors
                  </span>{' '}
                  and click{' '}
                  <span className="font-medium text-foreground">
                    Add custom connector
                  </span>
                  .
                </li>
                <li>
                  Name it{' '}
                  <span className="font-medium text-foreground">EverySub</span>{' '}
                  and paste the server URL above.
                </li>
                <li>
                  Click{' '}
                  <span className="font-medium text-foreground">Connect</span>{' '}
                  and approve access when EverySub opens.
                </li>
              </ol>
              <div className="flex flex-col gap-1.5 border-t pt-3">
                <span className="text-xs font-medium text-muted-foreground">
                  Or via Claude Code CLI
                </span>
                <div className="flex items-center gap-2">
                  <pre className="min-w-0 flex-1 overflow-x-auto rounded-md border bg-background px-3 py-2 font-mono text-xs text-foreground">
                    <code>{claudeCodeCommand}</code>
                  </pre>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Copy Claude Code command"
                    onClick={() =>
                      void copy(
                        'claude-cli',
                        claudeCodeCommand,
                        'Command copied',
                      )
                    }
                  >
                    {copiedKey === 'claude-cli' ? (
                      <CheckIcon className="size-3.5" />
                    ) : (
                      <CopyIcon className="size-3.5" />
                    )}
                  </Button>
                </div>
              </div>
            </div>
          </Tabs.Panel>

          <Tabs.Panel
            value="chatgpt"
            className="rounded-lg border bg-muted/30 p-3.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <div className="flex flex-col gap-2.5 text-muted-foreground">
              <ol className="list-decimal space-y-1.5 pl-4">
                <li>
                  In ChatGPT, add a custom MCP server (available on plans and
                  workspaces that allow custom MCP connectors) and enter the
                  server URL above.
                </li>
                <li>
                  Keep authentication set to{' '}
                  <span className="font-medium text-foreground">OAuth</span>.
                </li>
                <li>
                  Continue to EverySub to sign in and approve the requested
                  permissions.
                </li>
              </ol>
              <a
                href={CHATGPT_MCP_DOCS_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex w-fit items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
              >
                OpenAI custom MCP setup guide
                <ExternalLinkIcon className="size-3" aria-hidden />
              </a>
            </div>
          </Tabs.Panel>

          <Tabs.Panel
            value="cursor"
            className="rounded-lg border bg-muted/30 p-3.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <div className="flex flex-col gap-2.5">
              <p className="text-muted-foreground">
                Add EverySub to{' '}
                <code className="rounded bg-background px-1.5 py-0.5 font-mono text-xs text-foreground">
                  ~/.cursor/mcp.json
                </code>
                , then open the authorization link Cursor shows to sign in:
              </p>
              <div className="relative">
                <pre className="overflow-x-auto rounded-md border bg-background p-3 pr-10 font-mono text-xs text-foreground">
                  <code>{cursorConfig}</code>
                </pre>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Copy Cursor config"
                  className="absolute top-2 right-2"
                  onClick={() =>
                    void copy('cursor-json', cursorConfig, 'Config copied')
                  }
                >
                  {copiedKey === 'cursor-json' ? (
                    <CheckIcon className="size-3.5" />
                  ) : (
                    <CopyIcon className="size-3.5" />
                  )}
                </Button>
              </div>
            </div>
          </Tabs.Panel>

          <Tabs.Panel
            value="other"
            tabIndex={0}
            className="rounded-lg border bg-muted/30 p-3.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            <div className="space-y-1.5 text-muted-foreground">
              <p>
                EverySub supports remote MCP over Streamable HTTP with OAuth 2.1
                + PKCE, automatic Protected Resource Metadata discovery, Dynamic
                Client Registration, and Client ID Metadata Documents.
              </p>
              <p>
                Point any compatible MCP client at the server URL above and
                complete the browser authorization flow.
              </p>
            </div>
          </Tabs.Panel>
        </Tabs.Root>
      </CardContent>
    </Card>
  );
}
