# Gesture Score · 本地交互网站

## 每次启动

双击 **启动拼贴网站.bat**。它会检查并启动本地 YOLOE 切割服务，再启动 Streamlit 网站并打开浏览器。网页地址优先使用 `http://127.0.0.1:8502/`；如果该端口被其他程序占用，会自动选择可用的本地端口。

不要只双击 `app.py` 或直接打开 `static` 文件：网站需要 Streamlit 和 YOLOE 两个本地进程。搜索切割依赖 YOLOE 服务；拼贴和音乐在网页中运行。启动日志保存在 `logs\website.log` 与 `logs\yoloe.log`。

## 固定工作流

1. 搜索英文元素词（如 `flower`、`person`、`tree`），等待 YOLOE 扫描画作并生成透明切片。
2. 点击最多五个切片放进 **Preparation Tray**。
3. 将准备框中的切片拖到画布，单独移动、变形和排列。
4. 点击 **Finish collage**，再点 **Generate & perform** 播放八小节音乐。

每次启动都使用此文件夹内的 `app.py`、`yoloe_service.py` 和 `static` 素材库。后续网页代码修改请改本目录下的 `app.py`；不要改原工作区副本后期待此目录自动变化。源画、模型切割缓存和导出的本地场景也留在 `static` 内。

## 项目文件

- `app.py`：网站界面、画布交互、手势与 Web Audio 音乐
- `yoloe_service.py`：本地 YOLOE 搜索和自动切片服务（8765 端口）
- `static/artworks/`：333 幅本地画作
- `static/generated/`：已有切片和后续搜索缓存
- `static/vendor/mediapipe/`：本地手势识别文件
- `static/scene_viewer.html`、`local_scene_service.py`：本地场景查看器与可选场景服务
- `yoloe-26n-seg.pt`：随项目保存的 YOLOE 权重

## Python 环境

此电脑的启动器会优先使用现有项目环境：`LOCAL_HOME\Documents\Codex\2026-11-17\2-3-3d-mcp-ollama-https\.venv`。如果把文件夹复制到另一台电脑，需要先创建 Python 3.12 环境并运行 `pip install -r requirements.txt`，再双击启动器。首次使用模型扫描可能需要下载 YOLOE 文本编码器；已有 `static/generated` 缓存可直接重用。

## 修改与备份

把本文件夹作为此网站的唯一运行副本。修改 `app.py`、`yoloe_service.py` 或 `static` 后再运行启动器，进程会从这些本地文件加载；`static/generated` 中的已有缓存不会因启动而清空。重要改动可复制备份整个“交互网站”文件夹。


