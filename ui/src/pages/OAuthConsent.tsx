import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { LoginForm } from "@/components/login-form";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { useSupabaseUser } from "@/lib/supabase/hooks/useSupabaseUser";

async function consent(
  account: string,
  decision: "preview" | "allow" | "deny" | "disconnect",
  query = "",
) {
  const {
    data: { session },
  } = await createClient().auth.getSession();
  if (!session || session.user.id !== account) throw Error("Session changed");
  const body = new URLSearchParams(query);
  body.set("decision", decision);
  body.set("account", account);
  const res = await fetch("/oauth/consent", {
    method: "POST",
    redirect: "error",
    headers: { Authorization: "Bearer " + session.access_token },
    body,
  });
  if (!res.ok) throw Error("Request failed");
  return res.json();
}

export function OAuthConsent() {
  const { user, isLoading } = useSupabaseUser();
  const { search } = useLocation();
  return (
    <main className="mx-auto max-w-md px-5 py-12">
      <p className="mb-4 font-semibold text-blue-700">tryjunie</p>
      {isLoading ? (
        "確認中…"
      ) : user ? (
        <Approval
          key={user.id + search}
          account={user.id}
          email={user.email}
          query={search}
        />
      ) : (
        <>
          <p className="mb-5">
            ChatGPT との連携を確認するには、tryjunie にログインしてください。
          </p>
          <LoginForm />
        </>
      )}
    </main>
  );
}

function Approval({
  account,
  email,
  query,
}: {
  account: string;
  email?: string;
  query: string;
}) {
  const [status, setStatus] = useState<
    "loading" | "ready" | "saving" | "failed"
  >("loading");
  useEffect(() => {
    let current = true;
    consent(account, "preview", query)
      .then((result) => {
        if (current) setStatus(result.ok ? "ready" : "failed");
      })
      .catch(() => {
        if (current) setStatus("failed");
      });
    return () => {
      current = false;
    };
  }, [account, query]);
  async function decide(decision: "allow" | "deny") {
    setStatus("saving");
    try {
      const result = await consent(account, decision, query);
      const dest = new URL(result.redirect);
      if (
        dest.origin !== "https://chatgpt.com" ||
        dest.pathname !== "/connector_platform_oauth_redirect"
      )
        throw Error();
      window.location.replace(dest.href);
    } catch {
      setStatus("failed");
    }
  }
  if (status === "loading") return <p>連携内容を確認中…</p>;
  if (status === "failed")
    return (
      <p role="alert">
        連携を確認できませんでした。ChatGPT からもう一度接続してください。
      </p>
    );
  return (
    <section className="space-y-5 rounded-xl border bg-white p-6 text-slate-900 shadow-sm">
      <h1 className="text-xl font-bold">ChatGPT と連携しますか？</h1>
      <p className="break-all text-sm">{email ?? account}</p>
      <p>ChatGPT に次の操作を許可します。</p>
      <ul className="list-disc space-y-2 pl-5 text-sm">
        <li>すべての日付のタスクと説明、見積もり、実績の読み取り</li>
        <li>タスクの作成・変更・並べ替え</li>
        <li>計測の開始・中断・再開・終了</li>
      </ul>
      <p className="text-sm text-slate-600">
        連携は最長30日間有効です。インテグレーションキー画面からいつでも解除できます。
      </p>
      <div className="flex gap-3">
        <Button
          className="flex-1"
          variant="outline"
          disabled={status !== "ready"}
          onClick={() => decide("deny")}
        >
          拒否する
        </Button>
        <Button
          className="flex-1"
          disabled={status !== "ready"}
          onClick={() => decide("allow")}
        >
          許可する
        </Button>
      </div>
    </section>
  );
}

export function DisconnectChatGPT() {
  const { user } = useSupabaseUser();
  const [message, setMessage] = useState("");
  async function disconnect() {
    if (
      !user ||
      !window.confirm("このアカウントの ChatGPT 連携をすべて解除しますか？")
    )
      return;
    try {
      await consent(user.id, "disconnect");
      setMessage("ChatGPT との連携を解除しました。");
    } catch {
      setMessage("解除に失敗しました。再度お試しください。");
    }
  }
  return (
    <section className="mb-8 space-y-3 rounded-lg border p-5">
      <h2 className="font-semibold">ChatGPT 連携</h2>
      <p className="text-sm">
        OAuth
        によるアクセスを停止します。発行済みのインテグレーションキーは引き続き使えます。
      </p>
      <Button variant="outline" onClick={disconnect}>
        ChatGPT 連携を解除
      </Button>
      <p role="status">{message}</p>
    </section>
  );
}
