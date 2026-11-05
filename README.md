# 欲证｜NLP 课程实验智能体

面向有 Python / PyTorch 基础的 NLP 学生。平台把统计计数、模型结构与真实运行数据、代码练习、训练对照和欲证 Agent 连在一起，帮助学生提出预测、动手验证并解释结果。当前可运行的实验包括 N-gram + Add-One 统计语言模型、BPE 子词切分、Embedding 输入表示、Word2Vec 训练目标、小型 Transformer Encoder、单层 tanh RNN、单层 LSTM、单层 GRU 的**中文序列实验**、BERT 遮盖词元预测，以及比较 CFG / CSG 示例文法的产生式与成员判断；依据上传的实验说明书或课件安排实验路径属于后续规划。

品牌候选图标二已作为统一品牌位图资源加入仓库，并用于登录页、首页和各模型可视化页面：

![欲证候选图标二](web/yuzheng-mark-candidate-02.png)

## 启动

建议使用 Python 3.12，在项目根目录创建独立的 `.venv`。以下命令中的 `python` 应指向 Python 3.12；若系统默认版本不同，请换成该解释器的完整路径。CPU 版 PyTorch 已能运行当前实验，无需安装 CUDA 或准备 GPU：

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install torch --index-url https://download.pytorch.org/whl/cpu
.\.venv\Scripts\python.exe -m pip install -r requirements-bert.txt -r requirements-word2vec.txt
# 首次配置时复制模板；已有 config.local.ps1 则保留
if (-not (Test-Path config.local.ps1)) { Copy-Item config.example.ps1 config.local.ps1 }
# 编辑课程邀请码和账号上限；Agent 对话需要另填 DeepSeek Key
. .\config.local.ps1
.\.venv\Scripts\python.exe -X utf8 -m lab.server
```

`requirements-bert.txt` 提供 BERT 的 Transformers 与 safetensors 依赖；`requirements-word2vec.txt` 提供中文词级切分所需的 jieba。`.venv` 不进入 Git。若旧配置包含 `KMP_DUPLICATE_LIB_OK`，应移除它并修复依赖冲突，不用该变量绕过重复 OpenMP runtime 检查。

配置完成后，日常启动可直接运行：

```powershell
powershell -ExecutionPolicy Bypass -File .\start.ps1
```

该脚本会加载 `config.local.ps1`，优先使用项目 `.venv` 的 Python，在后台启动服务并把运行日志写入 `artifacts/server.stdout.log` 与 `artifacts/server.stderr.log`。若 8000 端口上的服务已经运行，普通启动只显示访问地址；更改后端代码后，运行 `powershell -ExecutionPolicy Bypass -File .\start.ps1 -Restart` 重新加载代码。`-Restart` 只会停止确认是 `python -m lab.server` 的占用进程。

然后打开 http://127.0.0.1:8000 。首次使用时还没有账号，请先点“注册”，使用 `config.local.ps1` 中的 `NLP_INVITE_CODE` 创建自己的账号，之后再用账号和密码登录。默认最多注册 12 人，每个账号每天最多提问 Agent 40 次；可通过 `NLP_MAX_USERS` 和 `NLP_AGENT_DAILY_LIMIT` 调整。小型分类实验的语料子集和初始模型权重已附带；若需要重新制作，运行 `.\.venv\Scripts\python.exe scripts/prepare_data.py` 和 `.\.venv\Scripts\python.exe -m lab.train`。每个账号首次使用时复制一份初始模型；当前模型和训练记录保存在 `artifacts/users/<账号ID>/`，每次新训练的独立权重保存在其 `runs/` 目录。同一时刻只运行一个训练任务，其他训练请求会提示稍后重试。

BERT 页面使用 `google-bert/bert-base-chinese`，在 CPU 上对一条短文本做前向推理，不执行微调。尚未缓存时需要下载 checkpoint，后续复用 Hugging Face 本地缓存；缓存齐全时可在启动服务前设置 `$env:HF_HUB_OFFLINE = "1"` 进行离线演示。输入必须恰好包含一个 `[MASK]`，分词后最多 48 个词元（含 `[CLS]`、`[SEP]`），超长输入会明确报错。页面展示 WordPiece、输入表示、13 组层间状态（输入及 12 层输出）、指定层与头的注意力和候选词概率。

BERT 服务最多保留最近两条输入的计算结果；同一输入切换层或注意力头时复用前向推理，只提取对应的注意力矩阵，不改变最终候选词。编辑文本后，页面会提示下方仍是上次结果，点击“运行 BERT”后更新。向量条形使用每行自己的尺度，注意力热力颜色使用当前矩阵的相对尺度，跨行或跨头比较时应读取数值。

## 接入欲证 Agent

首页的“欲证 Agent”面板采用“先写预测 → 查看本次运行数值 → 自己解释 → 获取针对性提示”的流程。右侧可切换输入编码、Padding Mask、Encoder 表示三个实验主题，分别读取真实的分词与词表 ID、词向量加位置向量、有无 mask 的注意力对照，以及注意力和 FFN 前后的表示。大模型按问题调用对应的本地实验工具，也可用程序检查学生填写的 mask 代码。模型在服务端运行工具，网页只接收回答和可定位到结构图的证据。欲证回答以安全的文本节点展示，常见强调和代码格式会正常渲染。目前预测和解释只保留在当前页面会话，尚未建立教师可查看的持久实验记录。当前默认接入 DeepSeek 的 OpenAI 兼容接口，单机开发或小组演示由**运行服务的团队成员**在 `config.local.ps1` 填写密钥；学生只输入课程账号与密码。

“输入编码”现有一节可独立完成的引导任务：先用简短概念卡了解 ID、词向量和位置向量；预测同一字换位置后的变化；读取当前账号模型两次真实前向推理的 ID、完整向量距离和单维相加；根据错误选项获得具体提示；最后换一个字完成迁移练习。选择“不确定”也能继续，点击案例链接可跳到结构图中的对应输入向量。概念选择由程序核对，学生的自由文字暂不自动判分，也不持久保存。

课程实验从 `/experiments.html` 进入，与 `/models.html` 的模型讲解和自由探索分开。首节 N-gram / Add-One 在 `/experiment.html`，工作台分为实验指导、实验准备、动手实践、验收与反思、实验报告五栏；目前后续实验仅展示规划入口。旧 `/ngram-guide.html` 会跳转到新工作台。首节学生按“预测 → 未平滑基线 → Add-One 对照 → 选取两处计数证据并计算 → 解释 → 换句复验 → 归档”完成任务；服务端固定 Bigram、语料与首句，只切换平滑，核对所选位置及概率。动手实践栏可逐词元查看计数；验收栏显示已完成的过程，报告栏汇集学生文字和运行证据。进度、已查看的提示和实验记录按账号保存在 `artifacts/users/<账号ID>/ngram_lesson.json`；模型知识页可单独打开，返回实验后进度保留。自由输入先检查训练词表覆盖，OOV 文本不会用于困惑度对照。解释阶段可选用已配置的大模型依据核对过的证据追问，消耗该账号的 Agent 调用额度；未配置密钥仍可用分层提示完成实验。开放式解释由学生自己写，当前不自动判定其科学性。

默认地址是 `https://api.deepseek.com`，默认模型名为 `deepseek-flash`；如更换服务，可设置 `NLP_AGENT_BASE_URL` 和 `NLP_AGENT_MODEL`。配置需要在**启动服务前**加载。未配置密钥时，Agent 对话按钮不可用，但“查看有无 mask 对照”仍会调用本地模型并显示可跳转的证据。Agent 不会自动重训模型。

**正式面向学生时，学生不应自行配置密钥。** 当前 `127.0.0.1` 本地服务适合开发与演示；最终应由团队托管应用后端并统一管理密钥，学生只通过网页访问。不要把共享密钥写进前端、安装包或发到学生电脑上。当前已有账号、邀请码、人数上限及按用户隔离的训练文件；公网部署还需要 HTTPS 反向代理、资源配额与服务监控。交付架构见 [交付与密钥方案](docs/交付与密钥方案.md)，实验交互见 [实验 Agent 第一阶段规格](docs/实验Agent第一阶段规格.md)。

## 当前范围

- 首页 `/` 采用“上方实时结构图、下方分模块课程讲解”的长页面：输入真实文本，查看对应张量与权重，然后阅读 Embedding、Self-attention、Encoder、分类、训练与代码实验。讲解中的按钮可跳回对应计算步骤；训练和代码题直接调用本地接口。
- 原实验控制台保留在 `/lab.html`，仍提供教学范例 / 自由输入、观察 / 动手、训练版本记录和详细热力图。独立网状页保留在 `/graph.html`。
- 顶部“模型与实验选择”展开课程实验地图：N-gram 与 Add-One 平滑、BPE、Embedding、Word2Vec 的 CBOW/Skip-gram、RNN/LSTM/GRU、Transformer Encoder、BERT，以及 CFG / CSG 形式语言实验。N-gram + Add-One、BPE、Embedding、Word2Vec、Transformer Encoder、RNN、LSTM、GRU 和句法文法独立实验可运行。N-gram 页面展示逐位置上下文计数、条件概率、零频和困惑度；BPE 页面展示高频 pair、逐步合并、子词序列和长度对照；Embedding 页面在 `/api/embedding/trace` 读取当前账号 Transformer checkpoint 的真实词表与权重，展示 ID、词向量行、位置向量和逐维相加；Word2Vec 页面在相同词级语料和上下文窗口上训练 CBOW 与 Skip-gram，并展示样本、损失和邻近词；RNN 页面逐词元展示输入向量、前一隐藏状态、新隐藏状态和分类概率；LSTM 与 GRU 页面展示各自的门控计算及隐藏状态；`/grammar.html` 用有界示例推导 `aⁿbⁿ` 与 `aⁿbⁿcⁿ`，比较单个非终结符左部与上下文规则，并不宣称是通用自然语言句法分析器。旧 checkpoint 如果没有 `init_seed`，Embedding 页面不展示训练前的推测数值。Word2Vec 使用 jieba 分词和小型 CCSD 情感评论子集，结果用于观察训练目标，不作为通用词义质量排名。Add-One 是 N-gram 的平滑方法，BPE 是切分方法，Embedding 是表示组件，CBOW/Skip-gram 是 Word2Vec 的训练目标；这些条目按知识关系组织，不假装它们是可互换的网络层。工程状态和新增模块 checklist 见 [开发路线图](docs/开发路线图.md)。
- BERT 独立实验位于 `/bert.html`，通过 `/api/bert/trace` 读取真实预训练 checkpoint 的遮盖预测。输入表示区区分词元、位置、句段向量相加后的原始值与 LayerNorm 后的 `hidden_states[0]`；候选概率不是情感分类准确率，注意力不是因果归因。
- 真实分词、Token ID、padding mask、逐头注意力权重与预测概率。
- 交互式计算回放：点击汉字、目标位置、注意力头和计算步骤，查看本次推理的 Embedding、Q/K/V、分数、mask、softmax、V 汇总、Encoder 输出及分类概率；支持逐步播放。
- 首页输入区提供课程范例和自由输入，默认载入 10 字短句。旧控制台的「固定短句示例 · 新页面」会明确改用示例；「当前文本 · 网状图」则将真实实验轨迹传入独立网状页。首页及网状页均覆盖模型最多 48 个有效 token；更长输入按模型原规则截断并提示。超过 16 个 token 时，全体模式每个查询只绘制权重最高的 4 条连线，完整权重仍在矩阵中。
- 网状页可在「全部词元」和「单个词元」之间切换，并以 0.5–3 倍速播放。全体模式让所有有效位置一同推进；追踪模式在对应模块旁显示训练权重的形状、绝对值均值，并展示选中位置的本次计算数值。输入先用黑色，Q/K/V 分路着色，注意力混合后为各输出位置分配不同颜色。Self-attention 区域随机打散词元位置只用于减少连线重叠，不代表模型给词元分类，也不是最终分类的归因。
- 首页架构参考 Transformer Explainer 的全屏交互结构图加下方讲解文章；结构画布含彩色 Q/K/V 流线和注意力计算卡片。页面与模型交互按本项目的中文分类 Encoder 实现。
- 首页 07 提供输入表示、缩放注意力分数、Padding Mask、Encoder 残差归一化、分类前有效词元汇总五个表达式练习。每题先说明输入、目标和代码位置；程序用两组固定张量检查形状与数值，失败时指出具体不一致的位置、给出排查线索和搜索词。通过语法与形状检查后，可把学生表达式放进当前账号模型对当前文本做一次受控前向推理，对照模块输出、注意力、句向量和分类概率；上方主结构图仍显示参考模型，学生表达式不会写回权重。错误答案可由服务端再调用已配置的大模型生成补充建议，并一键带着问题跳转欲证 Agent；密钥不进入浏览器。程序判题先返回，模型建议随后单独加载且计入该账号的每日调用额度；模型不可用时仍可完成练习。
- Agent 面板可围绕当前文本和选中的注意力位置提问；模型按需调用 `compare_padding` 或 `check_mask_expression`，依据本地工具结果回答。独立的证据按钮无需大模型即可比较同一模型有无 mask 的结果，证据卡片可跳回图上位置。
- 服务端小语料训练；网页可调轮数、学习率、batch size 和初始化种子，固定数据划分，展示训练/验证准确率、Macro-F1 和混淆矩阵。首页 06 的参数选择同步高亮 08 中的真实 PyTorch 训练代码；08 另提供未执行的预训练分类接口示例。08 的研究工作台要求学生先锁定可反驳的假设，再揭示账号内两版的真实参数、逐轮指标、训练/验证差距和各类别 F1；相同参数设置可用不同初始化种子重复训练，并查看分数范围及相同种子的配对差异。学生可自拟困难文本，用保存的 A/B 权重做单句回放。写出解释、替代解释及下一次实验后，服务端 Agent 会依据这些真实记录给出针对性追问，不代写结论。每次新训练保存独立权重；旧版本只有末轮指标时仍可比较，缺少独立权重时不能回放。
- 按节点展示与当前计算对应的公式、概念说明和观察任务。
- 自由输入只用于推理。模型仅对小规模中文口语评论进行过训练，其他领域和长篇文本的分类结果不可靠。

语料来源：[CCSD: A Colloquial Chinese Sentiment Dataset](https://github.com/Xu-913/CCSD)，仓库标注 Apache-2.0。脚本固定抽样种子，从正向、中性、负向三类各取 800 条，共 2400 条；训练/验证固定为每类 640/160 条。训练时可以单独改变初始化种子 2026、2027 或 2028，以检验结论是否对起始权重敏感。单次固定划分的对照不能证明参数在其它数据或模型上普遍更好。

Transformer 与 RNN/LSTM/GRU 分类实验为方便逐字追踪，采用**按字切分**：每个汉字、标点或连续英文/数字串是一个 token。ID 是 token 在训练词表中的整数索引，`0=<PAD>`、`1=<UNK>`；ID 的大小没有语义顺序。Word2Vec 使用 jieba 词级切分，BERT 使用预训练的 WordPiece 词表；不同实验的 ID 不可直接比较。

本项目当前是纵向原型。分类准确率受小语料和从零训练影响，展示重点是可核对的计算轨迹及实验对照。
当前代码题在隔离的固定测试张量上检查填写表达式的语义；通过后展示引擎中同一 mask 逻辑的真实运行结果。后续可将受约束的学生实现接入模型运行。

交互展示参考了 [Transformer Explainer](https://poloclub.github.io/transformer-explainer/) 的逐步探索方式。这里使用本地 PyTorch 的中文情感分类 Encoder，计算内容和交互代码按本项目模型编写；它的 padding mask 与 GPT 生成模型的因果遮挡不同。

当前播放的是单句**前向推理**。颜色用于跟踪当前观察位置；注意力阶段的连线宽度对应本次计算的权重，经过信息混合与非线性变换后，不代表原字对最终分类的精确贡献。训练反向传播的逐步回放尚未加入。
