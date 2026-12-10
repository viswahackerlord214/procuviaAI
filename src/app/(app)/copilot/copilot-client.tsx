"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bot, MessageSquare, Plus, Send, Wrench } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/ui/blocks";
import { Card, Badge } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn, timeAgo } from "@/lib/utils";
import { createConversationAction, sendCopilotMessageAction } from "@/lib/actions/copilot";

interface Conv {
  id: string;
  title: string;
  updated_at: string;
}
interface Msg {
  id: string;
  role: string;
  content: string;
  tool_calls?: { name: string; resultSummary: string }[] | null;
  created_at: string;
}

const SUGGESTIONS = [
  "Compare our latest steel quotations",
  "Which supplier has the best delivery record?",
  "Find invoices with quantity discrepancies",
  "Show delayed purchase orders",
  "Generate a procurement summary for this organization",
];

export function CopilotClient({
  conversations,
  activeId,
  initialMessages,
  aiConfigured,
  aiLabel,
}: {
  conversations: Conv[];
  activeId: string | null;
  initialMessages: Msg[];
  aiConfigured: boolean;
  aiLabel: string;
}) {
  const router = useRouter();
  const [input, setInput] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [messages, setMessages] = React.useState<Msg[]>(initialMessages);

  React.useEffect(() => {
    setMessages(initialMessages);
  }, [initialMessages, activeId]);

  async function newChat() {
    const res = await createConversationAction();
    if (!res.ok || !res.data) {
      toast.error(!res.ok ? res.error : "Failed to create conversation");
      return;
    }
    router.push(`/copilot?c=${res.data.id}`);
    router.refresh();
  }

  async function send(textOverride?: string) {
    const text = (textOverride ?? input).trim();
    if (!text) return;
    setSending(true);
    try {
      let convId = activeId;
      if (!convId) {
        const created = await createConversationAction(text.slice(0, 60));
        if (!created.ok || !created.data) {
          toast.error(!created.ok ? created.error : "Failed to create conversation");
          return;
        }
        convId = created.data.id;
      }
      setInput("");
      setMessages((prev) => [...prev, { id: `tmp-${Date.now()}`, role: "user", content: text, created_at: new Date().toISOString() }]);
      const res = await sendCopilotMessageAction(convId, text);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setMessages((prev) => [...prev, res.data as Msg]);
      if (convId !== activeId) router.push(`/copilot?c=${convId}`);
      router.refresh();
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="AI Procurement Copilot"
        title="Procurement Assistant"
        description="Ask questions about your quotations, suppliers, purchase orders, invoices, and spend. Every answer queries live organization records."
        actions={
          <div className="flex items-center gap-2">
            <Badge variant={aiConfigured ? "success" : "outline"}>{aiLabel}</Badge>
            <Button size="sm" onClick={newChat}>
              <Plus className="h-3.5 w-3.5" /> New Chat
            </Button>
          </div>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        {/* Conversation History */}
        <Card className="h-[620px] flex flex-col overflow-hidden">
          <div className="border-b px-3.5 py-2.5 text-xs font-semibold text-slate-700">Conversations</div>
          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {conversations.length === 0 ? (
              <div className="px-3 py-8 text-center text-xs text-slate-400">No conversations yet</div>
            ) : (
              conversations.map((c) => (
                <Link
                  key={c.id}
                  href={`/copilot?c=${c.id}`}
                  className={cn(
                    "block rounded-lg px-2.5 py-2 text-xs transition-colors",
                    c.id === activeId ? "bg-emerald-50 text-emerald-900 font-medium" : "text-slate-600 hover:bg-slate-50",
                  )}
                >
                  <div className="flex items-center gap-1.5 truncate">
                    <MessageSquare className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span className="truncate">{c.title}</span>
                  </div>
                  <div className="mt-0.5 text-[10px] text-slate-400">{timeAgo(c.updated_at)}</div>
                </Link>
              ))
            )}
          </div>
        </Card>

        {/* Chat Area */}
        <Card className="h-[620px] flex flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center">
                <div className="mb-3 rounded-full bg-emerald-50 p-3 text-emerald-600">
                  <Bot className="h-6 w-6" />
                </div>
                <h3 className="text-sm font-semibold text-slate-900">Ask Procuvia Copilot</h3>
                <p className="mt-1 max-w-md text-xs text-slate-500">
                  Connected to your organization&apos;s suppliers, quotations, POs, GRNs, invoices, and spend ledger.
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2 max-w-xl">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => send(s)}
                      className="rounded-full border bg-slate-50 px-3 py-1.5 text-xs text-slate-700 hover:bg-emerald-50 hover:border-emerald-200"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m) => (
                <div key={m.id} className={cn("flex", m.role === "user" ? "justify-end" : "justify-start")}>
                  <div
                    className={cn(
                      "max-w-[85%] rounded-xl px-4 py-3 text-xs leading-relaxed",
                      m.role === "user" ? "bg-navy text-white" : "border bg-slate-50 text-slate-800",
                    )}
                  >
                    <div className="whitespace-pre-wrap">{m.content}</div>
                    {Array.isArray(m.tool_calls) && m.tool_calls.length > 0 && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-slate-200 pt-2">
                        {m.tool_calls.map((tc, idx) => (
                          <span key={idx} className="inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 text-[10px] text-slate-500 border">
                            <Wrench className="h-2.5 w-2.5" /> {tc.name}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
            className="flex items-center gap-2 border-t p-3"
          >
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about quotations, delayed POs, invoice discrepancies, or spend…"
              disabled={sending}
            />
            <Button type="submit" loading={sending}>
              <Send className="h-4 w-4" />
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
