# tryjunie MCP

従来の Supabase Function のルートは引き続きインテグレーションキー専用。
Vercel の /mcp は OAuth 専用で、Supabase のログイントークンやインテグレーションキーは受け付けない。
ユーザーの Supabase セッションは同意の確認と解除にだけ使う。

## ChatGPT 用の事前登録クライアント

| 項目 | 値 |
| --- | --- |
| issuer | https://tryjunie.vercel.app |
| MCP / resource | https://tryjunie.vercel.app/mcp |
| authorization endpoint | https://tryjunie.vercel.app/oauth/authorize |
| token endpoint | https://tryjunie.vercel.app/oauth/token |
| client_id | tryjunie-chatgpt |
| token_endpoint_auth_method | none (public client, PKCE S256) |
| redirect_uri | https://chatgpt.com/connector_platform_oauth_redirect |
| scope | tasks:manage |

[OpenAI の認証仕様](https://developers.openai.com/plugins/build/auth) に従い、ポータルのコールバック URL が完全一致することを確認する。異なる場合は oauth.ts と OAuthConsent.tsx とテストを一緒に更新する。動的登録、任意の戻り先、Codex CLI 専用コールバックは未対応。プレビュー環境から本番への同意リクエストは拒否する。

認可コードは90秒間有効で一度だけ交換できる。アクセストークンは15分間、連携は許可後の初回交換から最長30日間有効。更新時に両方のトークンを変更し、古い更新トークンの再使用で連携を失効する。同時更新は避ける。インテグレーションキー画面から同じユーザーの ChatGPT 連携を一括解除できる。期限切れのレコードは次回の認可コード発行時に削除する。

## 反映と確認

1. 既存のタスク計測と dots のマイグレーションを確認し、20270101120000_mcp_oauth.sql を適用。service_role のみが RPC を実行できることを確認。
2. リポジトリ直下から supabase functions deploy tryjunie-mcp --no-verify-jwt を実行。各経路の認証は関数が担当。従来 URL で有効なキーと無効なキーのテストを行う。
3. ui を Vercel に反映。/.well-known/oauth-protected-resource/mcp と /.well-known/oauth-authorization-server が JSON を返し、未認証の /mcp が 401 と WWW-Authenticate を返すことを確認。プロキシで Authorization、Origin、WWW-Authenticate が保持されることを確認。
4. 審査用のアカウントで拒否、許可、一覧取得、作成、更新、解除、解除後の 401 を確認。アクセスログにヘッダー、認可コード、フォーム本文を記録しない。公開前に両ホストでレート制限を確認する。
5. 切り戻しは Vercel、関数の順に前版へ戻す。不要になった連携は失効させる。

## ローカル検証

関数ディレクトリで deno check index.ts と deno test handler_test.ts を実行。
PostgreSQL 統合テストは使い捨ての作業コピーのルートで実行する。Node 24 を使用。
Supabase Auth のユーザー取得と HTTP 通信を置き換え、実際のマイグレーションと MCP ハンドラーを通す。

```sh
npm install --no-save --package-lock=false @electric-sql/pglite@0.6.4 @modelcontextprotocol/sdk@1.32.3 zod@3.25.76
node --test supabase/tests/oauth.mjs
```
