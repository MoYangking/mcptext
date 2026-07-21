# Universal Command MCP

一个跨 Windows/Linux 的通用命令执行 MCP 服务。它只负责 MCP 工具与本机进程执行，不实现 Bearer Token；远程部署时应接在你现有的鉴权层后面。

`execute_command` 会继承 MCP 服务进程的权限：服务由 root 或 Administrator 启动时，命令也使用相同权限。

## 功能

- Windows 默认使用 `cmd.exe /d /s /c`
- Linux/macOS 默认使用 `/bin/sh -c`
- 可显式选择 `cmd`、`powershell`、`pwsh`、`sh`、`bash`
- 支持工作目录、环境变量、stdin、超时和输出编码
- 返回 stdout、stderr、退出码、信号、耗时和截断状态
- 同时支持 stdio 和无状态 Streamable HTTP
- 导出 `createCommandServer()`，可以直接嵌入已有 MCP/HTTP 服务

## 安装与构建

需要 Node.js 20 或更高版本。

```bash
npm install
npm run build
```

## npx 快速运行

无需全局安装，stdio 模式直接运行：

```bash
npx -y universal-command-mcp
```

MCP 客户端配置：

```json
{
  "mcpServers": {
    "command": {
      "command": "npx",
      "args": ["-y", "universal-command-mcp"]
    }
  }
}
```

使用 npx 启动 Streamable HTTP：

```powershell
$env:MCP_TRANSPORT = "http"
$env:MCP_HOST = "0.0.0.0"
$env:MCP_PORT = "3000"
npx -y universal-command-mcp --http
```

Linux：

```bash
MCP_TRANSPORT=http MCP_HOST=0.0.0.0 MCP_PORT=3000 npx -y universal-command-mcp --http
```

远程部署平台通常只需要启动命令：

```bash
npx -y universal-command-mcp@latest --http
```

服务会自动读取平台注入的 `PORT` 和 `HOST`。HTTP 模式必须显式传入 `--http` 或设置 `MCP_TRANSPORT=http`；仅存在 `PORT` 时仍保持标准 stdio 模式，以兼容使用 `npx` 包装部署的 MCP 平台。远程 MCP 客户端应连接 `https://你的域名/mcp`，而不是在客户端再次运行 `npx`。

也可以直接从 GitHub 启动最新源码版本：

```bash
npx -y github:MoYangking/mcptext --http
```

## stdio 模式

```bash
npm start
```

或：

```bash
node dist/index.js --stdio
```

客户端配置示例：

```json
{
  "mcpServers": {
    "command": {
      "command": "node",
      "args": ["/absolute/path/universal-command-mcp/dist/index.js"]
    }
  }
}
```

Windows 路径示例：

```json
{
  "mcpServers": {
    "command": {
      "command": "node",
      "args": ["C:\\mcp\\universal-command-mcp\\dist\\index.js"]
    }
  }
}
```

## Streamable HTTP 模式

PowerShell：

```powershell
$env:MCP_TRANSPORT = "http"
$env:MCP_HOST = "0.0.0.0"
$env:MCP_PORT = "3000"
npm start
```

Linux：

```bash
MCP_TRANSPORT=http MCP_HOST=0.0.0.0 MCP_PORT=3000 npm start
```

MCP 地址为 `http://服务器地址:3000/mcp`，健康检查为 `GET /health`。HTTP 模式默认监听 `0.0.0.0`，并兼容 `MCP_PORT`/`PORT` 和 `MCP_HOST`/`HOST`。

如果你的 Bearer Token 网关运行在另一台机器或容器中，可设置 `MCP_HOST=0.0.0.0`，再由网关转发 `/mcp`。

## 工具参数

```json
{
  "command": "whoami",
  "shell": "auto",
  "cwd": "/tmp",
  "env": {
    "EXAMPLE": "value"
  },
  "inheritEnv": true,
  "stdin": "optional input",
  "timeoutMs": 120000,
  "maxOutputBytes": 10485760,
  "outputEncoding": "utf8"
}
```

- `timeoutMs: 0`：不设置超时。
- `maxOutputBytes: 0`：不限制保留的 stdout/stderr 大小。
- 中文 Windows 使用传统代码页时，可设置 `outputEncoding: "gbk"`；使用 UTF-8 的命令保持默认值即可。

全局默认值可通过环境变量设置：

- `MCP_COMMAND_TIMEOUT_MS`，默认 `120000`
- `MCP_COMMAND_MAX_OUTPUT_BYTES`，默认 `10485760`
- `MCP_COMMAND_ENCODING`，默认 `utf8`

## 嵌入已有服务

```ts
import { createCommandServer } from "universal-command-mcp";

const server = createCommandServer();
// 将 server 连接到你已有且已经处理 Bearer Token 的 MCP transport。
```

也可只复用执行函数：

```ts
import { executeCommand } from "universal-command-mcp";

const result = await executeCommand({
  command: "uname -a",
  shell: "bash",
  timeoutMs: 0,
});
```

## 测试

```bash
npm test
```
