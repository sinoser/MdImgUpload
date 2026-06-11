# 调试指南

本文档说明如何在本地运行、调试这个 VSCode 扩展，以及常见问题的排查方法。

## 准备工作

### 1. 安装依赖

扩展依赖 `axios` 和 `form-data`，首次运行前必须先安装：

```bash
npm install
```

如果不装，扩展加载时会直接报 `Cannot find module 'axios'`。

### 2. 用 VSCode 打开项目

用 VSCode 打开整个项目根目录（包含 `package.json` 的那一层），不要只打开单个文件。

## 启动调试

项目已经在 `.vscode/launch.json` 里配好了启动项，直接：

1. 按 `F5`（或菜单 Run → Start Debugging）
2. 会弹出一个新的 VSCode 窗口，标题带 `[Extension Development Host]`
3. 你的扩展就运行在这个新窗口里，源窗口保持调试器状态

> 这个新窗口是一个独立的 VSCode 实例，专门用来测试扩展。它的设置、打开的文件都和你日常用的环境隔离。

## 配置图床信息

在 **扩展开发窗口**（带 `[Extension Development Host]` 的那个）里：

1. `Ctrl+,` 打开设置
2. 搜索 `Markdown Image Uploader`
3. 填写配置：
   - **Base URL**（必填）：图床地址，如 `https://your.domain`，结尾不要带 `/upload`
   - **Auth Code**（必填）：上传认证码，或 `imgbed_` 开头的 API Token
   - 其余三项可选，按需填写

## 准备测试文件

在扩展开发窗口里随便建个文件夹，放图片和 Markdown 文件。可以这样组织来同时验证子目录支持：

```
test/
  ├─ demo.md
  ├─ pic.png
  └─ assets/
       └─ sub/
            └─ deep.png
```

`demo.md` 内容：

```markdown
# 测试

![同级图片](./pic.png)

![子目录图片](assets/sub/deep.png)

![在线图片应被跳过](https://example.com/online.png)
```

## 触发上传

打开 `demo.md`，用任一方式触发：

- 右键编辑器 → `Upload Images to ImgBed`
- 或 `Ctrl+Shift+P` → 输入 `Upload Images to ImgBed`

**预期结果：**

- 两张本地图片被替换成完整在线链接（`https://your.domain/file/xxx`）
- 那条 `https://example.com/...` 的在线图片保持不变（被跳过）
- 右下角提示 `Successfully uploaded 2 images!`

## 查看日志与排查

代码里有大量 `console.log`，能帮你定位问题。打开方式：

1. 在扩展开发窗口里 `Ctrl+Shift+P`
2. 输入并执行 `Developer: Toggle Developer Tools`
3. 切到 **Console** 标签

能看到的关键日志：

- `Found matches:` — 正则匹配到的图片数量
- `Resolved absolute path:` — 每张图片解析出的本地绝对路径
- `Upload successful:` — 上传成功的链接和替换结果
- `Upload failed:` — 上传失败的详细错误

## 修改代码后如何重新加载

改完 `extension.js` 后，**不需要**重新按 F5，只要：

- 在扩展开发窗口里按 `Ctrl+R` 重新加载窗口，或
- 在源窗口的调试工具栏点 **重启**（🔄）按钮

新代码立即生效。

## 常见问题

### `Cannot find module 'axios'`

依赖没装。在项目根目录跑 `npm install`。

### 提示 `Unauthorized`

请求到达了服务器但认证没通过。检查：

- **Auth Code** 是否填对
- 如果用的是 `imgbed_` 开头的 API Token，确认它有 `upload` 权限
- 扩展会把认证值同时放进 `Authorization` 头和 `authCode` 查询参数，两种凭据都兼容；若仍失败，多半是凭据本身无效或权限不足

### 提示 `Image file not found`

本地图片路径解析后找不到文件。检查：

- Markdown 里的相对路径是否相对于 **md 文件所在目录** 正确
- 路径里有空格 / 中文时，确认文件确实存在（扩展会自动处理 URL 编码和尖括号包裹）

### 提示 `Please configure the ImgBed base URL`

`baseUrl` 没填。到设置里补上图床地址。

### 上传成功但链接打不开

确认 `baseUrl` 填的是可公网访问的域名，且没带末尾的 `/upload`。

## 打包成 VSIX（可选）

本地验证没问题后，可以打包成可安装的 `.vsix`：

```bash
npm install -g @vscode/vsce
vsce package
```

会在项目根目录生成一个 `.vsix` 文件，可通过 VSCode 的「从 VSIX 安装」直接安装使用。
