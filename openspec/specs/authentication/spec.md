# authentication

## Purpose

持久化登录会话。以下 Requirements 为当前能力约束；迁移详情保留原设计与历史验证边界，历史记录不代表本次重新验收。

## Requirements

### Requirement: 持久化登录会话

系统 SHALL 使用 Node 后端校验登录与持久化会话，受保护接口必须验证资源归属。

#### Scenario: 持久化登录会话的边界行为

- **WHEN** 用户退出后再次请求受保护资源
- **THEN** 会话失效且请求不能继续读取受保护数据。

### Requirement: 账号资源隔离

受保护资源接口 MUST 校验当前用户的项目访问权。

#### Scenario: 账号资源隔离行为

- **WHEN** 用户请求其他账号的项目资源
- **THEN** 拒绝访问，不返回资源内容。

### Requirement: 会话恢复与退出

系统 SHALL 在刷新时恢复有效会话并在退出时撤销会话。

#### Scenario: 会话恢复与退出行为

- **WHEN** 页面刷新且登录态有效
- **THEN** 通过现有 me 接口恢复用户，不要求重新登录。

## Implementation evidence

- `backend-node/app/service/auth.ts`
- `backend-node/app/lib/auth_schema.ts`

## 迁移详情

<a id="login-auth-shell"></a>

### login-auth-shell

#### 登录页与退出登录壳层

##### 用户目标

为分镜系统提供一个统一的登录入口和退出登录入口，让未登录用户先进入登录页，登录后才能访问项目页、工作台、资产库和新建项目页。

##### 工作流

1. 未登录用户访问任意业务页时，重定向到 `/login`。
2. 用户在登录页输入账号和密码，点击登录。
3. 前端创建本地会话并跳转到 `/projects`。
4. 已登录用户访问 `/login` 时，自动跳转到 `/projects`。
5. 用户在顶部账户菜单点击 `退出登录` 后，清除本地会话并回到 `/login`。

##### 数据形状

本期只做前端壳层登录，不接真实后端鉴权。

本地会话结构：

```ts
type AuthSession = {
  account: string;
  displayName: string;
  roleLabel: string;
};
```

存储位置：

- `localStorage.storyboard_auth_session`

##### UI 规则

- 登录页采用视频背景。
- 视频地址由前端环境变量提供：
  - `VITE_LOGIN_BG_VIDEO_URL`
- 未配置视频地址时，登录页使用深色渐变背景回退。
- 登录页右侧保留登录卡片，内部表单行为以现有 Figma Make 方案为基线。
- 所有业务页顶部右侧显示统一账户菜单：
  - 用户名
  - 角色标签
  - 账号设置（占位）
  - 退出登录

##### 失败与重试

- 账号或密码为空：阻断并显示错误提示。
- 若未配置 `VITE_LOGIN_BG_VIDEO_URL`：不报错，直接使用静态深色背景。
- 本期不校验真实账号密码，不返回后端错误。

##### 验收标准

1. 未登录访问 `/projects`、`/workspace`、`/assets`、`/import` 时会跳转到 `/login`。
2. 登录成功后进入 `/projects`。
3. 已登录访问 `/login` 会跳回 `/projects`。
4. 顶部账户菜单可执行退出登录。
5. 退出登录后再次访问业务页会回到 `/login`。
6. 前端构建通过。

<a id="node-auth-login"></a>

### node-auth-login

#### Node 后端真实登录与会话落库

##### 用户目标

为当前 `backend-node/` 补齐真实登录能力，让用户通过账号密码登录，服务端创建并持久化会话，前端后续请求通过 Cookie 自动带上登录态。

##### 范围

本期只做：

1. 登录
2. 登出
3. 获取当前登录用户
4. API 鉴权中间件
5. 用户表、会话表自动建表
6. 启动时自动引导一个管理员账号

本期不做：

1. 注册
2. 忘记密码
3. 多角色权限系统
4. 账号设置页面

##### 数据结构

###### 用户表 `auth_users`

- `id`
- `account`
- `password_hash`
- `password_salt`
- `display_name`
- `role_label`
- `is_active`
- `last_login_at`
- `created_at`
- `updated_at`

约束：

- `account` 唯一

###### 会话表 `auth_sessions`

- `id`
- `user_id`
- `session_token_hash`
- `expires_at`
- `last_seen_at`
- `user_agent`
- `ip_address`
- `revoked_at`
- `created_at`
- `updated_at`

约束：

- `session_token_hash` 唯一

##### 环境变量

- `AUTH_BOOTSTRAP_ACCOUNT`
- `AUTH_BOOTSTRAP_PASSWORD`
- `AUTH_BOOTSTRAP_DISPLAY_NAME`
- `AUTH_BOOTSTRAP_ROLE_LABEL`
- `AUTH_SESSION_COOKIE_NAME`
- `AUTH_SESSION_TTL_DAYS`

规则：

- 启动时如果 `AUTH_BOOTSTRAP_ACCOUNT` 和 `AUTH_BOOTSTRAP_PASSWORD` 存在，则自动创建或更新该管理员账号
- 生产环境默认通过 `.env` 手动配置

##### 接口

###### `POST /api/auth/login`

请求：

```json
{
  "account": "admin",
  "password": "123456"
}
```

返回：

```json
{
  "code": 200,
  "data": {
    "id": 1,
    "account": "admin",
    "display_name": "创作者",
    "role_label": "分镜工作室"
  },
  "message": ""
}
```

行为：

- 校验账号密码
- 生成随机 session token
- 数据库存一份 token hash
- 响应写入 HttpOnly Cookie

###### `POST /api/auth/logout`

行为：

- 清理当前 session
- 删除 Cookie

###### `GET /api/auth/me`

行为：

- 从 Cookie 解析 session
- 返回当前登录用户

##### 鉴权规则

以下接口不鉴权：

- `/api/health`
- `/api/auth/login`
- `/api/auth/logout`

其他 `/api/*` 默认要求登录。

未登录时返回：

```json
{ "code": 0, "data": null, "message": "请先登录" }
```

##### 前端行为

1. 登录页调用 `POST /api/auth/login`
2. 登录成功后本地仅缓存用户展示信息
3. 刷新页面时通过 `GET /api/auth/me` 恢复登录态
4. 退出登录调用 `POST /api/auth/logout`
5. 未登录访问业务页时跳回 `/login`
6. 业务页任一 API 返回 HTTP 401 或 `message: "请先登录"` 时，清除本地用户缓存并立即跳转 `/login`
7. 会话过期跳转使用 `from` 参数记录当前内部路径，重新登录后返回原页面

##### 验收标准

1. Node 服务启动后可自动建表
2. 配置了 bootstrap 账号后可直接登录
3. 登录成功后关闭刷新页面仍保持登录
4. 会话失效后继续操作不会停留在业务页重复弹出“请先登录”，而是跳转登录页
5. 登出后无法继续访问业务接口
6. `backend-node` 构建通过
7. `storyboard-app` 构建通过
