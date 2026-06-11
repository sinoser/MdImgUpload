const vscode = require('vscode');
const path = require('path');
const fs = require('fs');
const axios = require('axios');
const FormData = require('form-data');

// 激活扩展
function activate(context) {
    console.log('Markdown Image Uploader is now active!');

    // 注册命令
    let disposable = vscode.commands.registerCommand('markdown-image-uploader.uploadImages', async () => {
        const editor = vscode.window.activeTextEditor;
        if (!editor) {
            vscode.window.showErrorMessage('No active editor!');
            return;
        }

        // 检查是否为Markdown文件
        if (editor.document.languageId !== 'markdown') {
            vscode.window.showErrorMessage('This is not a Markdown file!');
            return;
        }

        try {
            await processMarkdownImages(editor);
        } catch (error) {
            vscode.window.showErrorMessage(`Error: ${error.message}`);
        }
    });

    context.subscriptions.push(disposable);
}

// 处理Markdown中的图片
async function processMarkdownImages(editor) {
    const document = editor.document;
    const text = document.getText();
    const imageRegex = /!\[(.*?)\]\((.*?)\)/g;
    let uploadPromises = [];
    let replacements = [];

    // 获取配置
    const config = vscode.workspace.getConfiguration('markdownImageUploader');
    const baseUrl = (config.get('baseUrl') || '').trim().replace(/\/+$/, '');
    const authCode = config.get('authCode');
    const uploadChannel = (config.get('uploadChannel') || '').trim();
    const uploadFolder = (config.get('uploadFolder') || '').trim();
    const clearDescription = config.get('clearImageDescription');

    if (!baseUrl) {
        throw new Error('Please configure the ImgBed base URL in settings (markdownImageUploader.baseUrl)');
    }

    // 收集所有匹配项
    const matches = Array.from(text.matchAll(imageRegex));
    console.log('Found matches:', matches.length);

    for (const match of matches) {
        try {
            const [fullMatch, description, imagePath] = match;
            const matchIndex = match.index;

            console.log('Processing match:', { fullMatch, description, imagePath, matchIndex });

            if (!fullMatch || !imagePath || typeof matchIndex !== 'number') {
                console.log('Invalid match data:', { fullMatch, description, imagePath, matchIndex });
                continue;
            }

            // 检查是否为本地文件
            if (!imagePath.startsWith('http')) {
                const absolutePath = getAbsolutePath(imagePath, document.uri);
                console.log('Resolved absolute path:', absolutePath);

                if (fs.existsSync(absolutePath)) {
                    uploadPromises.push(
                        uploadImage(absolutePath, { baseUrl, authCode, uploadChannel, uploadFolder })
                            .then(url => {
                                // 根据配置决定是否清空描述
                                const newDescription = clearDescription ? '' : description;
                                const replacement = `![${newDescription}](${url})`;
                                replacements.push({
                                    original: fullMatch,
                                    replacement: replacement,
                                    start: matchIndex,
                                    end: matchIndex + fullMatch.length
                                });
                                console.log('Upload successful:', { url, replacement });
                            })
                            .catch(error => {
                                console.error('Upload failed:', error);
                                vscode.window.showErrorMessage(`Failed to upload ${path.basename(imagePath)}: ${error.message}`);
                            })
                    );
                } else {
                    console.log('File not found:', absolutePath);
                    vscode.window.showWarningMessage(`Image file not found: ${imagePath}`);
                }
            }
        } catch (error) {
            console.error('Error processing match:', error);
            vscode.window.showErrorMessage(`Error processing image: ${error.message}`);
        }
    }

    // 等待所有上传完成
    await Promise.all(uploadPromises);

    // 从后向前替换，以保持索引的准确性
    if (replacements.length > 0) {
        await editor.edit(editBuilder => {
            replacements.sort((a, b) => b.start - a.start).forEach(({ start, end, replacement }) => {
                const range = new vscode.Range(
                    document.positionAt(start),
                    document.positionAt(end)
                );
                editBuilder.replace(range, replacement);
            });
        });
        vscode.window.showInformationMessage(`Successfully uploaded ${replacements.length} images!`);
    } else {
        vscode.window.showInformationMessage('No local images found to upload.');
    }
}

// 获取绝对路径（支持任意层级的子目录相对路径）
function getAbsolutePath(relativePath, documentUri) {
    const cleaned = cleanImagePath(relativePath);
    if (path.isAbsolute(cleaned)) {
        return cleaned;
    }
    // 以 Markdown 文件所在目录为基准解析，因此子目录 / 上级目录都支持
    return path.resolve(path.dirname(documentUri.fsPath), cleaned);
}

// 清洗 Markdown 里的图片路径：去掉尖括号包裹、可选标题、URL 编码
function cleanImagePath(rawPath) {
    let p = rawPath.trim();
    // ![](<path with space.png>) 形式，去掉尖括号
    if (p.startsWith('<') && p.endsWith('>')) {
        p = p.slice(1, -1).trim();
    }
    // ![](path.png "title") 形式，去掉路径后的标题
    const titleMatch = p.match(/^(\S.*?)\s+["'(].*$/);
    if (titleMatch) {
        p = titleMatch[1];
    }
    // 处理 URL 编码（空格 %20、中文等）；解码失败则保留原值
    try {
        p = decodeURIComponent(p);
    } catch (e) {
        // 保留原始路径
    }
    return p;
}

// 上传图片到 CloudFlare ImgBed
async function uploadImage(imagePath, { baseUrl, authCode, uploadChannel, uploadFolder }) {
    const formData = new FormData();
    formData.append('file', fs.createReadStream(imagePath));

    // 拼接 query 参数，returnFormat=full 让接口直接返回完整链接
    const params = { returnFormat: 'full' };
    if (uploadChannel) {
        params.uploadChannel = uploadChannel;
    }
    if (uploadFolder) {
        params.uploadFolder = uploadFolder;
    }

    // 服务端支持两种认证：API Token（imgbed_ 开头，走 Authorization 头）
    // 与上传认证码（走 authCode 查询参数）。两者同时带上，填哪种都能通过。
    const headers = { ...formData.getHeaders() };
    if (authCode) {
        headers['Authorization'] = authCode;
        params.authCode = authCode;
    }

    try {
        const response = await axios.post(`${baseUrl}/upload`, formData, {
            params,
            headers,
            maxContentLength: Infinity,
            maxBodyLength: Infinity
        });

        const url = extractUrl(response.data, baseUrl);
        if (!url) {
            throw new Error(`Unexpected response: ${JSON.stringify(response.data)}`);
        }
        return url;
    } catch (error) {
        // 服务端返回的错误信息
        const data = error.response?.data;
        if (data) {
            const message = data.error || data.message || JSON.stringify(data);
            throw new Error(`Failed to upload image: ${message}`);
        }
        throw new Error(`Failed to upload image: ${error.message}`);
    }
}

// 从响应中解析出图片链接，并在需要时拼接 baseUrl
function extractUrl(data, baseUrl) {
    // 接口返回格式：[{ "src": "/file/xxx.jpg" }] 或 returnFormat=full 时为完整链接
    const item = Array.isArray(data) ? data[0] : data;
    if (!item || !item.src) {
        return null;
    }
    const src = item.src;
    if (/^https?:\/\//.test(src)) {
        return src;
    }
    return `${baseUrl}${src.startsWith('/') ? '' : '/'}${src}`;
}

function deactivate() {}

module.exports = {
    activate,
    deactivate
};
