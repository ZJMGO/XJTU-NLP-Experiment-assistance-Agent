# NLP WhyLab · 自然语言处理实验平台

<img src="web/yuzheng-mark-candidate-02.png" alt="NLP WhyLab 标志" width="80">

NLP WhyLab 是面向自然语言处理课程师生的浏览器实验平台。学生可以自由运行模型、查看中间计算，也可以按指导完成预测、对照和解释，把作答保存在个人实验档案中。教师可以布置班级任务，从看板查看学生已经核对的读数和仍需讨论的问题。

[平台介绍 PDF](presentations/课程大作业报告.pdf) · [项目演示](presentations/) · [本地启动](#快速启动) · [实验入口](#实验入口) · [使用文档](docs/)

## 实验入口

本机服务启动后，用邀请码注册并登录。以下地址均相对于 `http://127.0.0.1:8000`。

| 入口 | 可以做什么 |
| --- | --- |
| 模型目录 `/models.html` | 按模型名或想观察的量搜索 14 个原理讲解页、19 个自由交互主题。例如在 BPE 页回放合并规则，在 GloVe 页改变语料并查看共现次数。 |
| 课程实验 `/experiments.html` | 9 项指导课程按账号保存进度，RNN、LSTM、GRU 共用一课。首次体验可选 N-gram，比较加一平滑前后两个字对的概率。另有 1 项 BERT 指导预览，需准备预训练权重。 |
| 实验档案 `/portfolio.html` | 接着上次保存的步骤做实验，或打开已归档的结果，把当时的预测与实际读数放在一起看。 |
| 教师看板 `/admin.html` | 教师可布置班级实验，按学生和课程查看已核对的数值、学生自己的解释、复验计划和最近的提示。 |

模型原理页的“实验选择”可以直接换模型。Transformer 原理页在 `/`，自由探索工作台在 `/workbench.html?model=transformer`。课程目录与教师看板里的“管理实验页”可创建、修改个人任务。教师还可以发布班级任务，本站所有登录账号均可查看，学生可复制成个人练习。目录里的课程名称、说明和显示状态支持按个人或班级调整，归档记录仍可在实验档案中查阅。

实验程序在本机计算结果并核对读数。打开 **WhyLab 导师** 可以围绕当前步骤、参数和运行结果提问。开放问答需要连接模型服务，可用课程配置，也可在“AI 设置”中填写个人 API key。

## 快速启动

环境：Windows、PowerShell 和 Python 3.12；已验证的 CPU 环境使用 Python 3.12.14。下面的锁定文件记录已验证的直接及传递依赖；Node.js 22 用于前端回归测试。BERT 是可选推理环境，首次运行需要预训练权重。

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-core.lock.txt
if (-not (Test-Path config.local.ps1)) { Copy-Item config.example.ps1 config.local.ps1 }
```

编辑 `config.local.ps1`，填写课程邀请码和逗号分隔的教师/管理员账号名；如果由本机服务提供 WhyLab 实验导师，再配置服务端 API Key。这些账号仍需通过邀请码注册，服务启动时会按 `NLP_ADMIN_USERNAMES` 或 `NLP_TEACHER_USERNAMES` 提升角色。在项目目录中启动服务。

```powershell
powershell -ExecutionPolicy Bypass -File .\start.ps1
```

在本机打开[课程实验](http://127.0.0.1:8000/experiments.html)，用邀请码注册。进入 **N-gram / Add-One**，写下对加一平滑的预测，用同一句话运行基线和对照，再选择一个原本未见的字对核对概率。下次登录时可以从课程页继续。

### 可选模型与迁移

**已有工作区换盘时**，先停止旧目录的服务，保留 `config.local.ps1`、`artifacts/auth.sqlite3` 及其同名日志文件、整个 `artifacts/users/`。如果也复制了 `.venv`，先将它移出仓库备份，再在新目录执行上面的建环境命令。Windows 虚拟环境中的 `pip.exe` 等入口记录了创建时的绝对路径。

需要 BERT 遮盖预测时，再安装同一环境快照中的可选依赖：

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-bert.lock.txt
```

`requirements-bert.txt` 与 `requirements-word2vec.txt` 保留兼容版本范围，供依赖升级时参考；本地部署和 CI 使用锁定文件。更换 Python、操作系统或依赖版本后应重新执行完整回归，不能把当前快照视为其他环境的验收结果。

启动脚本会核对 8000 端口的服务健康、进程 ID 和当前项目身份，确认成功后才报告可用。它不会停止其他项目的服务。旧版服务缺少 `/api/health` 时，需要先确认并停止旧项目进程，再执行一次启动；新版本可用 `-Restart` 更新，仍只使用 8000 端口。

**在另一台 Windows 电脑上运行。** 从原电脑的 Git 仓库[导出项目 ZIP](#复现实验与打包)，将 `NLP-WhyLab-<短提交号>.zip` 复制到新电脑并解压，再按上面的命令新建虚拟环境、安装锁定的 CPU 依赖并创建本机配置。首次安装需要访问 PyPI 和 PyTorch CPU 软件源。随包提供的语料与四个教学 checkpoint 足以在无 API key 时运行核心实验；BERT 需要额外的依赖和约 411 MB 的中文预训练权重。可联网时运行 `python -X utf8 scripts/check_bert_real.py --allow-download`（使用上述虚拟环境的 Python），准备权重后可离线复验。启动后先用自己的邀请码注册，打开课程页运行一次 N-gram。教师账号名需与本机配置中的名称匹配。

GitHub Actions 在独立 Windows 运行器上安装核心依赖，运行回归，再把当前提交解压到含有空格和中文的临时目录。它通过 `start.ps1` 启动，注册临时学生和教师，执行 Transformer 推理和 N-gram 实验，并在重启后核对学生进度和教师查看学生记录的权限。[Windows 部署运行记录](https://github.com/ZJMGO/XJTU-NLP-Experiment-assistance-Agent/actions/workflows/checks.yml) · [部署检查脚本](scripts/check_windows_deploy.py)。默认服务地址是本机回环地址，每台电脑在本机浏览器中访问。Linux、macOS 和多机共用一个服务需另外配置及验收。

登录后可从任意模型页顶部打开“AI 设置”：填写个人 API key、Base URL 和模型名称即可使用任意 OpenAI-compatible 服务。个人 key 只提交给当前服务进程并保存在内存中，不写入浏览器、数据库或报告；使用个人 key 时不扣课程服务的每日次数。点击“清除个人 key”即可恢复服务端配置及其每日额度。教师可布置班级任务，学生的实验进度与证据供教师只读查阅。看板不会显示密码、会话令牌、服务端密钥或学生的 BYOK 密钥。正式公网部署前仍需 HTTPS 反向代理、登录限速、CSRF 防护、数据库备份和多进程会话存储。后端代码修改后可运行 `powershell -ExecutionPolicy Bypass -File .\start.ps1 -Restart`。本地配置、账号数据和运行日志不会提交到 Git。

## 复现实验与打包

运行下面的命令可从随附语料重算 N-gram 的平滑概率，并枚举 HMM 的 64 条标签路径。各位置的计数与概率保存在[实验结果 JSON](docs/报告附件/实验结果.json)。

```powershell
.\.venv\Scripts\python.exe -X utf8 docs/报告附件/复现实验.py
```

打包器读取 Git 当前提交。先提交要打包的修改，再在仓库根目录运行 `python -X utf8 scripts/package_project.py`。文件位于仓库旁的 `output/`，其中包含源码、语料、四个教学模型权重和使用文档。

## 测试

统一入口同时执行 Python 单元/接口测试、网页脚本语法检查和全部 Node 回归（含 Word2Vec 变体）。HTTP 测试串行复用 **8000**，不再创建随机监听端口；先停止当前项目服务，测试结束后用启动脚本恢复。若端口仍被占用，验证入口直接退出，不清理进程。

```powershell
.\.venv\Scripts\python.exe -X utf8 scripts/check.py
powershell -ExecutionPolicy Bypass -File .\start.ps1
```

服务运行期间可只检查前端，避免占用端口：`python scripts/check.py --node-only`。只检查 Python 使用 `--python-only`，可用 `--pattern test_delivery.py` 选择测试文件；Node 不在 PATH 时通过 `NODE_BINARY` 或 `--node` 指定可执行文件。CI 在 Windows、Python 3.12 与 Node 22 中执行同一入口。已备好可选依赖和权重时，可另行运行 `python -X utf8 scripts/check_bert_real.py`，按[真实 BERT 验收记录](docs/BERT课程实验指导书.md#真实权重验收与复现)复核模型和课程归档。

## 项目结构

```text
lab/             模型计算、实验逻辑与 HTTP 服务
web/             网页、交互脚本和样式
tests/           单元与接口测试
data/            教学语料
artifacts/       初始模型权重及本地运行数据
scripts/         数据准备和验证工具
docs/            实验指导书、模型计算记录与页面设计
presentations/   项目演示与页面截图
```

## 进一步阅读

- [开发路线图](docs/开发路线图.md)：已开放模块、接口和验收约定。
- [课程实验地图](docs/课程实验地图.md)：实验之间的知识关系与学习目标。
- [课程实验学生试用方案](docs/课程实验学生试用方案.md)：试用流程和观察记录。
- [本地部署与 AI 设置](docs/交付与密钥方案.md)说明邀请码、教师账号、模型服务和个人密钥的配置方式。
- [可视化视觉规范](docs/可视化视觉规范.md)：模型页面的布局与交互约定。

项目代码采用 [MIT License](LICENSE)。随附语料取自 [CCSD 的固定修订版](https://github.com/Xu-913/CCSD/tree/f6318214d20f88f8e60636d822abc8107ab5e3a8)，按种子 2026 从三个类别各抽取 800 条并转换为 JSONL，保留原始标签。仓库附有[上游 Apache-2.0 许可证](data/LICENSE-CCSD.txt)。BERT 使用 `google-bert/bert-base-chinese` 预训练模型。平台服务端 key 只应配置在 `config.local.ps1`；个人 BYOK key 只在登录后的“AI 设置”面板提交，绝不要写入网页、浏览器存储或提交到仓库。
