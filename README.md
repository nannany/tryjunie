# tryjunie

日ごとのタスクと見積もり時間を管理するアプリです。Web と Android で同じタスクを扱えます。MCP クライアントからもタスクの作成と日付別の検索ができます。

[Web アプリを開く](https://tryjunie.vercel.app/) · [開発環境のセットアップ](#開発環境のセットアップ)

## Web アプリでできること

- **予定を立てる** — 日付を選んでタスクを追加し、ドラッグ＆ドロップで順番を変更できます。
- **作業時間を見積もる** — 一覧でタイトルと見積もり時間（分）を直接編集し、合計見積もり時間と終了予定時刻を確認できます。
- **外部ツールと連携する** — インテグレーションキーの管理画面で MCP 連携用のキーを発行できます。

## アーキテクチャ

```mermaid
flowchart TB
    web["Web（React）"]
    android["Android（Jetpack Compose）"]
    client["MCP クライアント"] -->|stdio| bridge["MCP サーバー"]
    subgraph backend["Supabase"]
        auth["Auth"]
        api["データ API（PostgREST）"]
        fn["Edge Functions"]
        db[("PostgreSQL")]
        api --> db
        fn -->|キー照合・タスク操作| db
    end
    web -->|認証| auth
    android -->|認証| auth
    web -->|読み書き| api
    android -->|読み書き| api
    bridge -->|HTTP / x-integration-id| fn
```

Web と Android は Supabase Auth でログインし、各 SDK からデータ API を通じてタスク（`tasks`）とカテゴリ（`categories`）を読み書きします。

MCP サーバーは環境変数 `X_INTEGRATION_ID` の値をリクエストヘッダーに設定します。Edge Functions は `integration_keys` でキーを照合し、対応するユーザーのタスクを操作します。

| MCP ツール | Edge Function | 操作 |
| --- | --- | --- |
| `create_task` | [task-management](supabase/functions/task-management/index.ts) | タスクを作成 |
| `search_tasks_per_day` | [search-tasks-per-day](supabase/functions/search-tasks-per-day/index.ts) | 指定日のタスクを検索 |

## 開発環境のセットアップ

### Web

Node.js 22 系と npm を推奨します。接続先には開発用の Supabase プロジェクトを用意してください。ローカルで構築する場合は [Supabase のセットアップ手順](supabase/README.md) を参照してください。

1. リポジトリを取得し、依存関係をインストールします。

   ```bash
   git clone https://github.com/nannany/tryjunie.git
   cd tryjunie/ui
   npm ci --legacy-peer-deps
   ```

2. `ui/.env.local` を作成し、接続先の URL と anon キーを設定します。

   ```dotenv
   VITE_SUPABASE_URL=https://<project-ref>.supabase.co
   VITE_SUPABASE_ANON_KEY=<anon-key>
   ```

   `VITE_` で始まる変数はブラウザに公開されます。管理者用の `service_role` キーやインテグレーションキーは設定しないでください。

3. `ui/` で `npm run dev` を実行し、[http://localhost:5173](http://localhost:5173) を開きます。

### Android

Android Studio で [android/](android/) を開き、[設定例](android/local.properties.example) を参考に `android/local.properties` に Supabase の接続情報を設定します。Gradle Sync 後、実機またはエミュレーターで実行します。必要な SDK などは [Android の開発手順](android/README.md) を参照してください。

### MCP

[MCP サーバーの起動手順](mcp/README.ja.md) と合わせて、[実装](mcp/index.ts) の接続先を確認してください。現行の実装では関数のベース URL がコード内に固定されており、`SUPABASE_FUNCTION_URL` を設定しても切り替わりません。接続先を確認してから、その環境で発行したキーを MCP サーバーの環境変数 `X_INTEGRATION_ID` に設定してください。

## Web の開発コマンド

[ui/](ui/) で実行します。Web アプリは TypeScript、React、Vite を使い、画面のスタイリングには Tailwind CSS を採用しています。

| コマンド | 用途 |
| --- | --- |
| `npm run dev` | 開発サーバーを起動 |
| `npm run lint` | ESLint でコードを検査 |
| `npm run test -- --run` | Vitest でテストを一度実行 |
| `npm run build` | TypeScript の型チェック後、Vite でビルド |
| `npm run preview` | ビルド結果をローカルで確認 |

## ライセンス

[MIT License](LICENSE)
