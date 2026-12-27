# JPCC-Portal
PC Club Management System

GitHub Pages + Firebase Authentication + Cloud Firestore で動作するPC部向けポータルです。

## 現在の実装
- ユーザー名・パスワードログイン（Firebase内部ではプロジェクトIDを使った疑似メールIDを使用）
- 部員の仮登録と管理者承認
- 本名との紐づけ、部員・管理者ロール
- 出欠記録、大会実績、予定の基本機能
- Firestore Security Rules

## セットアップ
1. Firebase ConsoleでWebアプリを登録し、Firebase SDK設定を取得する。
2. `app.js` の `firebaseConfig` を実際の設定値に置き換える。
3. `firestore.rules` 内の `YOUR_PROJECT_ID` をFirebaseのプロジェクトIDに置き換える。
4. Firebase Console > Firestore Database > Rules に `firestore.rules` の内容を貼り付けて公開する。
5. Authentication > Sign-in method で Email/Password を有効にする。
6. Authentication > Users から最初の管理者アカウントを作成する。メール欄は `最初のユーザー名@プロジェクトID.firebaseapp.com` の形式、パスワードは管理者本人が設定する。
7. 作成した管理者のUIDをコピーし、Firestoreの `admins` コレクションにドキュメントID=そのUIDの空ドキュメントを作成する。
8. `usernames` コレクションにドキュメントID=管理者ユーザー名（小文字）を作成し、`uid`（string）にそのUID、`createdAt`（timestamp）を設定する。
9. 同じUIDで `users` コレクションに以下のフィールドを作成する。
   - `username`: 管理者のユーザー名（小文字）
   - `realName`: 管理者の本名
   - `role`: `admin`
   - `status`: `approved`
   - `createdAt`: timestamp
10. GitHubリポジトリの Settings > Pages で main / root を選択して公開する。

## アカウント運用
- 部員の仮登録はアプリから行い、管理者が本人確認後に本名を登録して承認します。
- 管理者が部員を直接追加する場合は、先にFirebase Authenticationでアカウントを作成し、UIDを管理画面に入力します。
- 追加の管理者は管理画面から権限を変更できます。
- 管理者権限の初期付与はFirebase Consoleで行います。
- Firebase Admin SDKの秘密鍵やパスワードをGitHubに保存しないでください。
- 本名などの個人情報は公開ソースコードやREADMEに記載しないでください。

## 注意
この初期版は小規模な部内利用向けの土台です。実運用前に、顧問の先生と個人情報の扱い・利用範囲を確認してください。Web API key自体はクライアントに含まれますが、Firestore Security Rulesでデータアクセスを制限してください。
