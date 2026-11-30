# RNN 实验工作台

RNN 原理讲解位于 `/rnn-explainer.html`，真实结构图和独立指导位于 `/rnn.html`；正式循环模型课程从 `/recurrent-experiment.html` 进入。以下记录单层 tanh RNN 的模型与训练能力，不复用 Transformer 的注意力、位置向量或门控解释。

## 实验流程

- 证据实验：在输入编码、递归更新、句末分类三个主题中，先写预测，再读取当前账号、当前文本、选中时间步的真实向量与数值，最后写解释。证据可定位回结构图。
- 课程讲解：依次说明词表 ID、24 维 Embedding、两条含偏置的线性路径、tanh 更新、最后有效状态和三类概率。
- 输入对照：在同一模型版本上运行 A/B 文本，展示各类概率及 B − A 差值，适合检验语序或否定词变化。
- 训练实验：从头训练当前账号的 RNN，查看逐轮损失、训练/验证准确率、Macro-F1 和末轮混淆矩阵。训练完成后，结构图与证据自动改用新版本。
- 代码练习：补全输入线性项、递归更新、最后有效状态三个表达式；程序使用两组固定张量核对形状和数值，不把学生表达式写入权重。
- 版本对照：选择保存的两个版本，核对训练参数、真实指标，并以两份独立权重回放当前句子。回放不切换当前模型。

本地证据、训练、对照和代码判题无需外部语言模型。WhyLab 实验导师对话另需服务端配置模型提供商，读取证据的工具为只读操作，不会启动训练。指导流程已有账号独立进度与报告；原理页中的临时观察与正式课程记录应分别理解，具体入口见开发路线图。

## 实现边界

| 文件 | 职责 |
| --- | --- |
| `web/rnn.html`、`web/rnn-workbench.css` | 证据面板、八节课程及统一视觉样式；样式使用 `--visual-*` 变量并限定在 `.rnn-page` |
| `web/rnn.js` | 结构图、真实前向轨迹和播放；暴露 `getRNNView`、`showRNNToken`、`pauseRNN`、`runRNNText` |
| `web/rnn-workbench.js` | 学习流程、证据、训练记录、输入/版本对照及练习；监听 `nlp-rnn-view` 与 `nlp-rnn-run-start` |
| `lab/rnn.py` | `TinyRNN`、checkpoint 加载及逐时间步前向轨迹 |
| `lab/rnn_workbench.py` | 账号内训练、不可变版本文件、元数据和保存权重回放 |
| `lab/rnn_practice.py` | RNN 表达式练习的受限解析和固定张量判题 |
| `lab/agent.py` | `RNNExperimentAgent` 及 RNN 专用只读证据工具 |
| `lab/server.py` | 已认证路由、账号锁及与 Transformer 共用的训练并发限制 |

同一文本、模型版本和观察位置共同标识当前证据。输入或版本切换后旧证据失效，过期请求不会覆盖新轨迹。读取预测与版本对照时保存请求前的条件快照。

训练结果位于 `artifacts/users/<账号ID>/rnn/`：`runs/0.pt` 保存初始权重，`runs/1.pt` 等保存每次独立训练，`experiments.json` 记录版本及当前版本，`model.pt` 为当前模型的便利副本。推理依据 manifest 解析不可变版本文件；manifest 使用原子替换发布，训练不会覆盖共享的 `artifacts/chinese_rnn.pt`。

## 接口

以下实验接口均使用当前登录账号。

| 方法 | 路径 | 输入与用途 |
| --- | --- | --- |
| GET | `/api/rnn/meta` | 当前版本、模型配置、训练历史和可比较版本 |
| GET | `/api/rnn/training-history` | 当前 RNN 元数据与训练历史的别名 |
| POST | `/api/rnn/trace` | `{text}`；返回当前账号 RNN 的真实轨迹及 `model_run` |
| POST | `/api/rnn/evidence` | `{text, query_index, lesson}`；读取本地数值证据 |
| POST | `/api/rnn/agent` | `{text, query_index, lesson, message, session_id}`；围绕当前证据对话 |
| POST | `/api/rnn/train` | `{epochs, learning_rate, batch_size, init_seed}`；训练并保存新版本 |
| POST | `/api/rnn/compare` | `{run_a, run_b, text?}`；版本指标对照，可选同句权重回放 |
| POST | `/api/rnn/practice/check` | `{module, expression}`；固定张量判题 |
| GET | `/api/agent/status` | 外部对话模型配置状态 |
| GET | `/source/rnn_workbench.py` | 在线训练实现源码 |

页面使用的 `lesson` 为 `encoding`、`recurrence`、`classification`；Agent 另可读取 `training` 证据。练习 `module` 为 `input`、`recurrence`、`readout`。

## CPU 范围与科学解释

模型为 24 维词向量、24 维单层 tanh RNN 和三分类头。数据使用 CCSD 固定划分：每类 640 条训练、160 条验证，共 1,920 / 480 条；划分种子为 2026，初始化种子不会改变数据划分。训练使用 AdamW 与交叉熵，最多使用 2 个 CPU 线程，无需 GPU 或下载大型模型。默认运行 2 轮、学习率 0.003、batch 32、初始化种子 2026；实际耗时取决于本机 CPU。

接口限制为 1–6 轮、学习率 0.0005–0.01、batch 16/32/64、种子 2026/2027/2028。输入最多 240 个字符，模型最多读取前 48 个有效词元，页面明确提示截断。首个隐藏状态为零；输入项和循环项各自含偏置；分类使用最后有效词元状态，PAD 不充当句末读出。

初始版本 0 的旧 checkpoint 未记录训练准确率，该项显示“未记录”；缺失的学习率和 batch 按旧训练脚本约定展示。包含版本 0 的比较会明确说明不能视为严格单变量实验。新训练版本可在相同数据划分下改变单一记录参数作对照，但一次训练仍不足以证明参数普遍更优。

内部向量的范数、距离、概率变化和注意到的词元均是计算证据，本身不证明因果贡献。两份独立训练权重的隐藏状态距离只表示该坐标表示下的数值差异。固定验证集用于教学观察，不作为独立测试集；围绕它反复调参后，不应把最佳验证分数称为泛化性能。

## 验证记录

2026-11-04：完整 unittest 套件 133 项通过；RNN 两个前端脚本通过 Node 语法检查。浏览器验证了预测与真实证据、输入对照、错误/正确表达式判题，以及完整 CCSD 划分上的一次 1 轮 CPU 训练、账号版本保存、结构图更新和新旧权重回放。检查桌面、900px、390px、320px 视口与明暗主题，未发现整页横向溢出或浏览器错误。当前运行环境未配置外部对话模型；Agent 的工具与版本一致性通过模拟提供商测试，本地证据功能已实测。
