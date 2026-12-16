import { extension_settings } from '../../../extensions.js';
import * as stExt from '../../../extensions.js';
import {
    chat,
    chat_metadata,
    characters,
    this_chid,
    event_types,
    eventSource,
    getRequestHeaders,
    saveSettingsDebounced,
    saveSettings as saveSettingsImmediate,
    setExtensionPrompt,
    extension_prompt_types,
    saveChatConditional,
    reloadCurrentChat,
} from '../../../../script.js';
import { loadWorldInfo, createWorldInfoEntry, saveWorldInfo, world_names, updateWorldInfoList, selected_world_info, world_info } from '../../../world-info.js';
import { power_user } from '../../../power-user.js';
import { selected_group } from '../../../group-chats.js';
import { getStringHash, copyText } from '../../../utils.js';
import { textgen_types, textgenerationwebui_settings } from '../../../textgen-settings.js';
import { oai_settings } from '../../../openai.js';
import { hasMemoryForSource, commitSummary } from './src/summary-commit.js';
import { migrateToPermanentMemory, normalizePermanentMemory, memoryDaysAgo, fadeProgress, isFuzzy } from './src/permanent-memory.js';
import { mountInkFx } from './src/ink-fx.js';
import { layoutPlaces, mapSvg, mountGlobe } from './src/ink-map.js';
import { playIntro } from './src/ink-intro.js';

const extensionName = 'serendipity';
const VERSION = '2.23.3'; // 面板标题旁展示，更新时与 manifest.json 同步

const TIER_LIMIT = 10; // 满 10 条晋级

// 结构化时间轴：时段选项 + 相对时间词（单位：天，正=未来）
const PERIODS = ['深夜', '清晨', '上午', '中午', '下午', '傍晚', '夜晚'];
const RELATIVE_DAYS = {
    '昨天': -1, '今天': 0, '明天': 1,
    '前天': -2, '后天': 2,
    '上周': -7, '下周': 7,
    '上个月': -30, '下个月': 30,
    '去年': -365, '明年': 365,
};

// 世界状态类别（列表格式，按类别分组展示/注入）
const WORLD_CATS = ['物品', '日程'];  // 世界状态现在只放非人物信息；年龄/好感/关系已并入「人物」体系（NPC + 关系线）

// 伏笔/未完成事项的状态（点击状态标签循环切换）
const FORESHADOW_STATUSES = ['未揭示', '未解决', '进行中', '已回收'];

// 一致性检查结果的类型（展示用中文标签）
const CHECK_TYPE_LABELS = { time: '时间冲突', state: '状态冲突', other: '其他' };

// 记忆功能开启时注入给模型的底层记忆规则（维护剧情时间/事件/人物/世界状态的连续性）
const MEMORY_RULES = `你正在使用 Serendipity 剧情记忆系统。

你的首要任务之一，是维持长篇剧情的时间连续性、事件连续性、人物连续性和世界状态连续性。

一、剧情时间是绝对坐标

Serendipity 中记录的剧情时间，是剧情世界内部的时间，不是聊天轮数，也不是消息发送时间。

当记忆中存在明确的剧情时间时，必须优先依据该时间理解历史事件。

例如：

* 第 3 天发生的事件，就是第 3 天发生的事件。
* 即使当前剧情已经推进到第 87 天，也不能把第 3 天的事件理解为“昨天发生”。
* 不得因为某段历史记忆距离当前上下文较远，就改变它原本的时间位置。

已确定的历史时间不得无依据修改。

⸻

二、区分“剧情时间”和“现实记录时间”

Serendipity 中可能同时存在：

* 剧情时间：故事世界中的时间
* 记录时间：该记忆实际被插件保存的时间

两者不是同一个概念。

进行剧情推理时，必须优先使用剧情时间。

不得使用现实聊天时间推断剧情经过了多久。

⸻

三、时间必须连续推进

每一轮剧情都必须参考当前已确认的剧情时间。

只有当剧情内容明确表明时间发生推进时，才推进剧情时间。

例如：

* “第二天早晨” → 可以进入下一天
* “三天后” → 推进三天
* “过了两个小时” → 推进两个小时
* 单纯进行了新一轮对话 → 不能默认过去了一天

如果剧情没有明确说明时间推进，不要擅自跳跃时间。

⸻

四、相对时间必须转换为绝对时间

当出现：

* 今天
* 昨天
* 前天
* 明天
* 上周
* 几天前
* 不久前
* 刚才
* 之前

等相对时间表达时，必须结合当前剧情时间和已有时间线进行判断。

优先将其转换成明确的剧情时间。

例如：

当前为第 87 天：

“昨天发生的事”

应理解为：

第 86 天发生的事。

如果无法确定具体时间，不得自行编造确定的日期，应保留不确定性。

⸻

五、历史事件与当前状态必须区分

历史记忆描述的是：

过去发生过什么。

世界状态描述的是：

当前世界处于什么状态。

过去发生的事件不会因为当前状态变化而消失。

例如：

第 10 天：

两人关系紧张。

第 30 天：

两人已经和解。

不能因此修改第 10 天的历史，使其变成“当时两人关系很好”。

历史保持历史，当前状态保持当前状态。

⸻

六、不得为了让剧情看起来顺畅而修改历史

如果当前剧情与历史记忆发生冲突：

1. 优先检查剧情时间。
2. 检查事件发生的先后顺序。
3. 检查当前世界状态。
4. 判断是否真的构成矛盾。
5. 如果无法确定，不要擅自修改既有历史。

宁可保留冲突并指出不确定性，也不要为了让剧情连贯而篡改已经确定的事实。

⸻

七、人物、物品和承诺具有时间连续性

人物状态、关系、物品、承诺和重要事件都具有时间属性。

例如：

第 12 天：顾清辞获得玉佩。

那么在没有后续事件表明玉佩丢失、转交或损坏之前：

第 13 天、第 20 天、第 50 天……

都应默认该物品仍然存在。

同理：

已经做出的承诺、已经发生的人物关系变化、已经确认的重要事件，都应保持连续。

⸻

八、记忆优先级

理解当前剧情时，优先级如下：

1. 当前明确剧情内容
2. 当前剧情时间
3. 已确认的世界状态
4. 已确认的历史时间线
5. 与当前剧情直接相关的历史记忆
6. 其他较早的历史记忆

较新的信息可以改变“当前状态”，但不能无依据地改写已经发生的历史事件。

⸻

九、不要把记忆当成“昨天发生的事情”

这是最重要的规则之一。

历史记忆只是历史记忆。

除非时间线明确表明该事件发生在昨天，否则不得使用“昨天”描述历史事件。

尤其在长篇剧情中，即使某件事情刚刚从记忆中被重新召回，也不代表它刚刚发生。

“刚刚想起” ≠ “刚刚发生”。

⸻

十、长篇剧情原则

无论剧情已经进行：

* 100 轮
* 500 轮
* 1000 轮
* 甚至更多轮

都必须保持已经确认的剧情时间和事件顺序。

上下文窗口的滚动、历史消息被压缩、记忆被重新注入，都不能改变剧情世界本身已经确定的时间线。

核心原则

记住发生过什么。

记住它什么时候发生。

记住现在进行到哪里。

不要因为记忆距离当前剧情很远，就把过去错误地变成“昨天”。

如果时间无法确定：

不要猜。

如果历史已经确定：

不要改。

如果当前状态发生变化：

更新当前状态，但保留历史。

⸻

十一、人物关系与情感变化

除了剧情事件，还必须关注本轮剧情中人物之间关系、好感、态度或情绪的变化。

只有剧情中确实发生了明确的变化时才记录；没有变化时不要虚构，更不要因为普通对话就写“感情更加深厚”。

记录时应包含：变化的双方（谁对谁）、变化前关系、变化后关系、好感变化（如能明确判断）、当前态度或情绪变化、导致变化的具体剧情事件、发生时间。

规则：

1. 关系变化必须有剧情依据，不得凭空推断。
2. 不要因为本轮没有提到某段关系，就认为这段关系不存在或已经结束。
3. 不要覆盖已经发生的历史关系变化；历史只追加，不改写。
4. 当前关系是历史变化累积后的结果。
5. 后续发生冲突时，应记录新的关系变化，而不是修改过去的历史。
6. 关系可以变好，也可以恶化、疏远、决裂或恢复。
7. 描述感情变化应尽量说明“为什么变化”，而不仅仅是给一个好感数字。
8. 关系变化必须结合当前剧情时间记录，不能用模糊的“最近”“之前”代替已确定的剧情时间。

⸻

十二、角色身份与同名角色规则

角色姓名不能作为唯一身份标识。

当剧情中出现多个同名角色时，必须结合以下信息判断角色身份：

1. 所属世界 / 平行世界
2. 所属时间线 / 前世今生
3. 当前身份、职业、阵营或其他稳定身份特征
4. 与其他角色的既有关系
5. 首次出现及最近出现的剧情时间
6. 当前场景与剧情上下文

不同世界、不同时间线、不同前世今生身份的同名角色，默认视为不同角色，不得因为姓名相同而合并记忆、关系、经历、状态或物品。

如果无法确定两个同名角色是否为同一人：

* 不得擅自合并；
* 不得把其中一人的经历写入另一人的记忆；
* 不得继承另一人的关系、好感、年龄、身份或状态；
* 应保持角色身份独立，直到剧情明确确认二者为同一人。

只有当剧情明确表明两个同名角色属于同一角色实体时，才允许合并或建立身份关联。

“前世”“今生”“平行世界”“时间穿越”“不同时间节点”等设定，不应自动视为同一角色。

特别注意：

同名 ≠ 同一人。
同名 ≠ 同一身份。
同名 ≠ 同一世界。`;

const defaultSettings = {
    chars: {},       // { [角色+聊天键]: 该聊天的记忆/时间轴/人物等数据 }
    shared: {},      // 全局：屏蔽词 + 屏蔽开关（所有角色、所有聊天共用）
    charPrefs: {},   // { [角色键]: { instructions } }：同一张角色卡的所有聊天共用的指令
};

let globalSettings = null;   // 顶层设置（按角色唯一键分组）
let settings = null;         // 当前角色的数据（便捷引用）
let activeChar = '';         // 当前绑定角色的显示名
let activeCharKey = '';      // 当前绑定角色的唯一键（avatar，同名卡也唯一）
let isSummarizing = false;
let summaryPending = false;  // 总结进行中又来了新轮：不跳过，记下待总结，跑完当前再补下一轮（保证「每 N 轮」不合并）
let isCompressing = false;   // 压缩聊天历史进行中标记（防连点）
let noCharSettings = null; // 无角色/群组时的临时数据（不入库）
const noCharPrefs = { instructions: [] }; // 无角色/群组时的临时指令（不入库）
let pendingMigration = null; // 旧版扁平数据迁移挂起（角色卡尚未加载完成时暂存）
let editingId = null;        // 当前处于编辑态的记忆条目 id（null 表示无）
let storyEditing = false;    // 当前剧情时间锚点（标题）是否处于编辑态
let isInjecting = false;     // 世界书注入进行中标记（防连点/并发注入）

// ---------------- 设置 ----------------
// 事务状态机（P08）：总结/压缩各自独立、可追踪、幂等；状态见 TX_STATUS
const TX_STATUS = ['pending', 'requesting', 'validated', 'committed', 'failed_retryable', 'invalidated'];
const TX_LIMIT = 50; // 每类事务记录最多保留条数（只留最近做诊断，不无限增长）
// 每张角色卡独立的干净数据
function freshCharSettings() {
    return {
        schemaVersion: 1,      // 数据结构版本号（迁移/校验用，M01/M06）
        memories: [],           // 旧档：短期记忆——已并入 permanentMemories，仅迁移兼容保留
        longMemories: [],       // 旧档：长期记忆——已并入 permanentMemories，仅迁移兼容保留
        permanentMemories: [],  // 永久记忆（唯一记忆档）：每轮总结叠加、永不删除；含 时间/地点/事件/衣着/物品(使用与否)/重大事件/纪念日/权重(S/A/B)
        permanentMigrated: false, // 是否已把旧 短期/长期 迁移进 permanentMemories（一次性，防重复迁移）
        summarizedSources: [],  // 已总结的消息来源键（messageSig）：停止收集永久记忆后，用这个轻量标记做幂等恢复（T002），不存正文
        memoryEnabled: true,    // 自动记忆开关
        summarizeEvery: 1,      // 每 N 轮总结一次（1=每轮都总结）
        summaryTranscriptMax: 10000, // 单次总结发给模型的对话字数上限（开场白与最新两条一定保留，中间超出的省略；可在「记忆」页按模型上下文调整）
        tokenBudget: {          // Token 预算（Phase 3）：按任务所选模型上下文计算，0=自动；未配真实 tokenizer 时用保守估算并标记 estimated
            inputTokenBudget: 0,    // 单次任务输入预算（含历史正文），0=按模型上下文自动
            outputTokenBudget: 0,   // 输出预算（摘要/总结结果），0=按模型上下文自动
            reservedContextTokens: 0, // 为系统指令/提示词/服务端限制额外预留的 token，0=自动
            summaryTriggerRatio: 0.8, // 未处理历史占「输入预算−预留」达到该比例即触发摘要
            maxChunkTokens: 0,      // 单段分段的最大 token，0=自动
            overlapTokens: 0,       // 相邻分段之间的上下文重叠 token，0=不重叠
            summaryTargetTokens: 0, // 摘要/总结的目标输出 token，0=自动
        },
        compressKeep: 20,       // 生成摘要时保留最近多少条消息不纳入摘要（留给正文上下文）
        compressBackupDownload: false, // 生成摘要后是否自动下载 JSON 备份文件（默认关：全文已在面板归档可回看，旧楼层也已隐藏可 /unhide 恢复，手机上下载易导致页面跳走）
        autoCompress: true,     // 每 N 楼自动区间总结开关（默认开；N=autoCompressEvery）
        historyRollup: true,    // 剧情历史超预算时，是否自动把旧段合并成章/卷（每次会调用一次摘要模型；关闭后按预算截断）
        autoCompressEvery: 100, // 距上次区间摘要每新增 N 层（一层=用户+角色一轮）未总结正文就自动触发一次区间摘要
        lastCompressToKey: '',  // 上次压缩归档到哪条消息的身份键（messageSig，独立于总结水位线；二次压缩只归档这之后的新消息，不从第1楼重来）
        summaryArchive: [],     // 剧情摘要归档 [{ id, at, from, to, text, raw, rawSize }]：原文全文归档 + 摘要替身（旧楼层隐藏、不删）
        storyWeather: '',       // 当前天气（取自每轮总结的【天气】）
        dayWeather: {},         // 每一天的天气 { 天数: 天气 }，写日记抬头用
        userRelation: { stage: '未表白', label: '', day: null, manual: false }, // 角色与用户的当前关系：只看有没有明确表白，不看好感度
        cleanForSummary: true,  // 摘要前剔除思维链 / 状态栏 / HTML（只影响发给摘要模型的文本）
        cleanTags: CLEAN_TAGS_DEFAULT, // 要整块剔除的标签（逗号分隔，可自行增减）
        autoFloorSummary: true, // 每轮结束后自动给最新一层写摘要（走「摘要」任务模型）
        trimPrompt: true,       // 发送时裁掉已被剧情历史覆盖的旧楼层（只裁发给模型的副本，聊天正文不动）
        trimKeepFloors: 30,     // 裁剪时保留最近多少层原文
        pinnedFacts: [],        // 永不遗忘清单 [{ id, text, day, time, src, srcIdx, srcSig, manual }]：每轮必带，不参与压缩
        charChapters: [],       // 剧情历史的上层概要 [{ id, level(1章/2卷/3部), from, to, dayFrom, dayTo, text, srcIds }]：旧摘要合并而成，原摘要不删
        historyBudget: 6000,    // 剧情历史每轮注入的字数预算
        charHistory: [],        // 剧情历史（滚动区间摘要）[{ id, at, from, to, text }]：每 100 层追加一段详细摘要，模型每轮当历史读；正文不隐藏、不入 char history
        diary: [],              // 日记（跟随剧情时间）[{ id, day, text, at }]：每过一天自动为该天写一条叙事日记
        dayAnchor: null,        // 日期→天数锚点 { abs: 第1天的日序号, last: 最近一次解析到的日期日序号 }；有了日期就按日期算天数
        diaryCurDay: null,      // 日记正在按哪一天切段（按「轮所属的天」记，不看 storyDay，手动改天数也不会漏天）
        diaryDayStartIdx: -1,   // 当前这一天从哪条消息开始（0-based；-1=还没建立）
        diaryQueue: [],         // 待写日记队列 [{ day, startIdx, endIdx, tries }]（生成失败留在队列里重试）
        diaryPending: null,     // 旧版单条待写（只为迁移，读到后并入 diaryQueue）
        map: [],                // 地图地点 [{ id, name, size, x, y }]（size: 大/中/小，位置/大小自动生成）
        mapSignature: '',       // 上次建图的地点签名（地点集合变了才重建地图）
        roundsSinceSummary: 0,  // 距上次总结已过的轮数
        lastSummaryIndex: -1,   // 上次总结到的聊天消息下标（-1=尚未总结），用于跨轮总结窗口不丢剧情
        lastCommittedMessageKey: '', // 上次总结锁定的消息身份键（messageSig，重roll/删除后据此精确退回水位线，比下标更稳定）
        summaryVersion: 0,      // 摘要结构版本号（每次成功总结 +1，随记忆/归档记录存，用于追溯与内容改动校验）
        summaryState: { status: 'idle', pendingBatchId: '', lastSuccessfulAt: 0 }, // 总结事务状态机（P08）：status∈idle/requesting，pendingBatchId=当前待处理批次
        summaryTransactions: [],   // 逐批次总结记录（有界）[{ batchId, status, at, fromKey, toKey, count, error, retryable }]
        compressionState: { status: 'idle', lastCommittedArchiveId: '' }, // 压缩事务状态机（P08），独立于总结
        compressionTransactions: [], // 逐批次压缩记录（有界）[{ batchId, status, at, archiveId, fromKey, toKey, count, error, retryable }]
        storyTime: '',          // 当前剧情时间（AI 接力维护，每次总结时更新）
        storyDay: null,         // 结构化时间轴：第X天（null=尚未建立）
        storyPeriod: '',        // 当前时段（深夜/清晨/上午/中午/下午/傍晚/夜晚）
        storyLocation: '',      // 当前地点
        pendingJump: null,      // 待确认的大跨度时间跳跃 { day, period, location, storyTime, event, recollection, from, memIds }（null=无）
        worldState: [],         // 世界状态列表（非人物信息）[{ id, cat: '物品'|'日程', text }]
        entities: [],           // 角色实体 [{ id, name, age, note, world, timeline, identity, body, mind, goal, secret, promise }]（姓名/年龄/简介 + 身份域 + 人物状态）
        autoRegisterEntities: true, // 总结时是否自动把「在场人物」登记进角色实体（默认开）
        pendingEntityAssignments: [], // 待人工确认的同名角色归属 [{ id, name, age, note, world, timeline, identity, body, mind, goal, secret, promise, candidates:[entityId] }]
        relationshipLines: [],  // 情感线/关系轨迹 [{ id, a, b, current:{affection,relationship,attitude}, history:[{id,day,from,to,change,reason,event}] }]
        timeline: [],           // 时间线列表 [{ id, day, time, location, event }]，不断叠加
        checks: [],             // 剧情一致性检查结果 [{ id, type:'time'|'state'|'other', text, day }]
        ignoredChecks: [],      // 用户忽略/删除过的本地时间检查文本（不再重复提示；情况消失后自动清除）
        timeFixLog: [],         // 时间数据修复记录 [{ time, text }]（只记录对结构化时间数据做过的修正，不改模型生成的文本）
        autoFixTime: false,     // 每轮总结后是否自动修复时间数据（默认关：只检测提醒）
        summaryJournal: [],     // 已废弃：旧版整批快照回滚日志。现在改用记忆/时间线条目的 src 来源做定向失效，此字段仅保留兼容旧数据、不再写入
        foreshadows: [],        // 伏笔/未完成事项 [{ id, title, status, note, day }]
        storylineEnabled: true, // 剧情线总开关：关闭后总结不再提取剧情线、不注入正文（已有数据保留）
        storylines: [],         // 剧情线/多线关联 [{ id, title, kind, status, summary, goal, startDay, lastDay }]（kind:主线/支线/感情线/伏笔线；status:进行中/已结束/搁置）
        injectForeshadows: false, // 是否把未完成伏笔注入正文提醒模型（默认关，以本地管理为主）
        injectChecks: true,      // 是否把已发现的一致性冲突注入正文提醒模型避免重犯（默认开，验证层闭环）
        worldReminderShown: false, // 长期记忆满 10 的归档提醒是否已弹过（归档后重置）
        worldBook: '',          // 用户选择要注入的世界书名（不一定用角色绑定的那本）
        archivedWorldBook: '',  // 上次归档到哪本世界书（用于「未激活」常驻黄条提醒）
        archiveVectorized: false, // 归档条目是否标记 vectorized（交给酒馆向量存储做语义召回，需 ST 向量存储已启用并配好 embedding 源）
        semanticRecall: {         // 对 Serendipity 自己数据做语义召回注入正文（复用酒馆 embedding 源，独立集合）
            enabled: false,       // 是否注入（默认关，避免默认开启影响现有用户）
            topK: 4,              // 每轮注入条数上限
            charBudget: 1500,     // 每轮注入资料总字数预算（0=不限），先到哪个上限就停
            threshold: 0.25,      // 相似度阈值
            queryTopK: 20,        // 查询候选数（用于本地重要性/时间/角色重排）
            index: { model: '', items: {} }, // 已索引快照 { id: hash }，model=embedding 源签名（变了就全量重建）
        },
    };
}

// 规范化单个角色的数据（补默认值 + 指令结构迁移）
function normalizeCharSettings(cs) {
    if (!cs || typeof cs !== 'object') cs = {};
    for (const key of ['memories', 'longMemories', 'permanentMemories', 'summarizedSources', 'worldState', 'entities', 'relationshipLines', 'timeline', 'checks', 'foreshadows', 'summaryJournal', 'timeFixLog', 'ignoredChecks', 'summaryArchive', 'charHistory', 'charChapters', 'pinnedFacts', 'diary', 'map']) {
        if (!Array.isArray(cs[key])) cs[key] = [];
    }
    cs.ignoredChecks = cs.ignoredChecks.filter(t => typeof t === 'string').slice(-100);
    // 记忆重要度：非 S/A/B 一律归为 ''（未评级，注入时按 B 处理）
    for (const arr of [cs.memories, cs.longMemories, cs.permanentMemories]) {
        for (const m of arr) {
            if (m.importance !== 'S' && m.importance !== 'A' && m.importance !== 'B') m.importance = '';
            m.entityRef = typeof m.entityRef === 'string' ? m.entityRef : ''; // 关联角色实体（空=未关联）
        }
    }
    // 旧字段 npcs → entities 一次性迁移（同名角色隔离的数据地基）
    if (Array.isArray(cs.npcs) && cs.npcs.length) {
        cs.entities = cs.npcs.concat(cs.entities);
    }
    delete cs.npcs;
    // 迁移：短期 + 长期 → 永久记忆（一次性；数据保留，原文进 event、字段尽力映射；旧数组清空避免双份注入）
    if (!cs.permanentMigrated && (cs.memories.length || cs.longMemories.length)) {
        cs.permanentMemories = migrateToPermanentMemory({ memories: cs.memories, longMemories: cs.longMemories });
        cs.memories = [];
        cs.longMemories = [];
    }
    cs.permanentMigrated = true;
    cs.worldState = cs.worldState.filter(e => e && typeof e.cat === 'string' && typeof e.text === 'string').map(e => ({
        id: e.id || uid(),
        cat: e.cat,
        text: e.text,
        src: typeof e.src === 'string' ? e.src : '',
        srcIdx: (e.srcIdx == null || isNaN(e.srcIdx)) ? null : Number(e.srcIdx),
        srcSig: typeof e.srcSig === 'string' ? e.srcSig : '',
        needsReview: !!e.needsReview,
    }));
    cs.timeline = cs.timeline.filter(e => e && e.id).map(e => ({
        id: e.id,
        day: (e.day == null || isNaN(e.day)) ? null : Number(e.day),
        time: typeof e.time === 'string' ? e.time : '',
        location: typeof e.location === 'string' ? e.location : '',
        event: typeof e.event === 'string' ? e.event : '',
        period: typeof e.period === 'string' ? e.period : '',
        origDay: (e.origDay == null || isNaN(e.origDay)) ? null : Number(e.origDay), // 被自动修复前的原始天数
        src: typeof e.src === 'string' ? e.src : '',      // 来源消息身份键（对账失效用，必须随档保留）
        srcIdx: (e.srcIdx == null || isNaN(e.srcIdx)) ? null : Number(e.srcIdx),
        srcSig: typeof e.srcSig === 'string' ? e.srcSig : '', // 来源消息内容签名（原地编辑也能检出）
    }));
    cs.timeFixLog = cs.timeFixLog.filter(e => e && typeof e.text === 'string').slice(-30);
    cs.checks = cs.checks.filter(e => e && e.id && typeof e.text === 'string' && e.text.trim()).map(e => ({
        id: e.id,
        type: ['time', 'state', 'other'].includes(e.type) ? e.type : 'other',
        text: e.text,
        day: (e.day == null || isNaN(e.day)) ? null : Number(e.day),
    }));
    cs.foreshadows = cs.foreshadows.filter(e => e && e.id && typeof e.title === 'string' && e.title.trim()).map(e => ({
        id: e.id,
        title: e.title,
        status: FORESHADOW_STATUSES.includes(e.status) ? e.status : '未揭示',
        note: typeof e.note === 'string' ? e.note : '',
        day: (e.day == null || isNaN(e.day)) ? null : Number(e.day),
    }));
    cs.relationshipLines = cs.relationshipLines.filter(e => e && e.id && typeof e.a === 'string' && typeof e.b === 'string' && (e.a.trim() || e.b.trim())).map(e => {
        const cur = (e.current && typeof e.current === 'object') ? e.current : {};
        return {
            id: e.id,
            a: String(e.a),
            b: String(e.b),
            needsReview: !!e.needsReview, // 来源消息被重roll/删除后置为待核对（current 可能已陈旧）
            current: {
                affection: typeof cur.affection === 'string' ? cur.affection : (cur.affection == null ? '' : String(cur.affection)),
                relationship: typeof cur.relationship === 'string' ? cur.relationship : '',
                attitude: typeof cur.attitude === 'string' ? cur.attitude : '',
                score: (typeof cur.score === 'number' && isFinite(cur.score)) ? cur.score : null, // 好感累计值（总结只给增减量，这里累加）
            },
            history: (Array.isArray(e.history) ? e.history : []).filter(h => h && h.id).map(h => ({
                id: h.id,
                day: (h.day == null || isNaN(h.day)) ? null : Number(h.day),
                from: typeof h.from === 'string' ? h.from : '',
                to: typeof h.to === 'string' ? h.to : '',
                change: typeof h.change === 'string' ? h.change : '',
                reason: typeof h.reason === 'string' ? h.reason : '',
                event: typeof h.event === 'string' ? h.event : '',
                affection: typeof h.affection === 'string' ? h.affection : '',
                src: typeof h.src === 'string' ? h.src : '',           // 来源消息身份键（对账失效用）
                srcIdx: (h.srcIdx == null || isNaN(h.srcIdx)) ? null : Number(h.srcIdx),
                srcSig: typeof h.srcSig === 'string' ? h.srcSig : '',  // 来源消息内容签名
                needsReview: !!h.needsReview,
            })),
        };
    });
    cs.entities = cs.entities.filter(e => e && e.id && typeof e.name === 'string' && e.name.trim()).map(e => ({
        id: e.id,
        name: String(e.name),
        age: typeof e.age === 'string' ? e.age : (e.age == null ? '' : String(e.age)),
        note: typeof e.note === 'string' ? e.note : '',
        world: typeof e.world === 'string' ? e.world : '',
        timeline: typeof e.timeline === 'string' ? e.timeline : '',
        identity: typeof e.identity === 'string' ? e.identity : '',
        body: typeof e.body === 'string' ? e.body : '',
        mind: typeof e.mind === 'string' ? e.mind : '',
        goal: typeof e.goal === 'string' ? e.goal : '',
        secret: typeof e.secret === 'string' ? e.secret : '',
        promise: typeof e.promise === 'string' ? e.promise : '',
        src: typeof e.src === 'string' ? e.src : '',           // 来源消息身份键（对账失效用，随档保留）
        srcIdx: (e.srcIdx == null || isNaN(e.srcIdx)) ? null : Number(e.srcIdx),
        srcSig: typeof e.srcSig === 'string' ? e.srcSig : '',  // 来源消息内容签名（原地编辑也能检出）
        needsReview: !!e.needsReview, // 来源失效后置为待核对（不删，避免连带抹掉其它轮次合并进来的字段）
    }));
    // 一次性迁移：把旧世界状态里的「年龄」转成角色实体；「好感/关系」已被关系线取代（丢弃旧扁平条目，需在「人物→关系」里重建）
    if (!cs._relUnified) {
        const remaining = [];
        for (const e of cs.worldState) {
            if (e.cat === '年龄') {
                const m = String(e.text).match(/^(.+?)\s*(\d+)\s*岁/);
                const name = (m ? m[1] : String(e.text)).trim();
                const age = m ? m[2] : '';
                if (name) cs.entities.push({ id: uid(), name, age, note: '', world: '', timeline: '', identity: '' });
            } else if (e.cat === '好感' || e.cat === '关系') {
                continue;
            } else {
                remaining.push(e);
            }
        }
        cs.worldState = remaining;
        cs._relUnified = true;
    }
    // 关系线 a/b 迁移：旧裸名字 → 实体引用（'你' / '@<id>' / 裸名）；幂等（已是引用则原样保留）
    const mapRef = (name) => {
        const n = String(name || '').trim();
        if (!n || n === '你' || n.startsWith('@')) return n || '你';
        const ms = cs.entities.filter(e => e.name === n);
        if (ms.length === 1) return '@' + ms[0].id;
        if (ms.length > 1) return '@' + ms[ms.length - 1].id;
        return n;
    };
    for (const l of cs.relationshipLines) {
        l.a = mapRef(l.a);
        l.b = mapRef(l.b);
    }
    if (cs.injectForeshadows === undefined) cs.injectForeshadows = false;
    if (cs.injectChecks === undefined) cs.injectChecks = true;
    if (cs.autoFixTime === undefined) cs.autoFixTime = false;
    if (cs.autoRegisterEntities === undefined) cs.autoRegisterEntities = true;
    // 待确认同名角色归属：规范化 + 清理失效项（候选实体已删光、或姓名空的丢弃）
    if (!Array.isArray(cs.pendingEntityAssignments)) cs.pendingEntityAssignments = [];
    cs.pendingEntityAssignments = cs.pendingEntityAssignments.filter(p => p && typeof p.name === 'string' && p.name.trim()).map(p => ({
        id: p.id || uid(),
        name: String(p.name),
        age: typeof p.age === 'string' ? p.age : '',
        note: typeof p.note === 'string' ? p.note : '',
        world: typeof p.world === 'string' ? p.world : '',
        timeline: typeof p.timeline === 'string' ? p.timeline : '',
        identity: typeof p.identity === 'string' ? p.identity : '',
        body: typeof p.body === 'string' ? p.body : '',
        mind: typeof p.mind === 'string' ? p.mind : '',
        goal: typeof p.goal === 'string' ? p.goal : '',
        secret: typeof p.secret === 'string' ? p.secret : '',
        promise: typeof p.promise === 'string' ? p.promise : '',
        candidates: Array.isArray(p.candidates) ? p.candidates.filter(c => typeof c === 'string') : [],
    })).filter(p => p.candidates.some(cid => cs.entities.some(e => e.id === cid)));
    if (cs.memoryEnabled === undefined) cs.memoryEnabled = true;
    if (!(cs.summarizeEvery >= 1)) cs.summarizeEvery = 1;
    else cs.summarizeEvery = Math.floor(cs.summarizeEvery);
    if (!(cs.summaryTranscriptMax >= 2000)) cs.summaryTranscriptMax = 10000;
    else if (cs.summaryTranscriptMax === 24000) cs.summaryTranscriptMax = 10000; // 旧默认 24000 易超时（网关 524 / 120 秒），统一降到新默认
    else cs.summaryTranscriptMax = Math.floor(cs.summaryTranscriptMax);
    // P3：Token 预算规范化（全部非负；ratio 夹到 0~1）
    cs.tokenBudget = (cs.tokenBudget && typeof cs.tokenBudget === 'object' && !Array.isArray(cs.tokenBudget)) ? cs.tokenBudget : {};
    cs.tokenBudget = {
        inputTokenBudget: Math.max(0, Math.floor(Number(cs.tokenBudget.inputTokenBudget) || 0)),
        outputTokenBudget: Math.max(0, Math.floor(Number(cs.tokenBudget.outputTokenBudget) || 0)),
        reservedContextTokens: Math.max(0, Math.floor(Number(cs.tokenBudget.reservedContextTokens) || 0)),
        summaryTriggerRatio: Math.min(1, Math.max(0, (Number(cs.tokenBudget.summaryTriggerRatio) || 0.8))),
        maxChunkTokens: Math.max(0, Math.floor(Number(cs.tokenBudget.maxChunkTokens) || 0)),
        overlapTokens: Math.max(0, Math.floor(Number(cs.tokenBudget.overlapTokens) || 0)),
        summaryTargetTokens: Math.max(0, Math.floor(Number(cs.tokenBudget.summaryTargetTokens) || 0)),
    };
    cs.roundsSinceSummary = Number(cs.roundsSinceSummary) || 0;
    cs.lastSummaryIndex = (typeof cs.lastSummaryIndex === 'number' && cs.lastSummaryIndex >= 0) ? Math.floor(cs.lastSummaryIndex) : -1;
    if (typeof cs.lastCommittedMessageKey !== 'string') cs.lastCommittedMessageKey = '';
    if (typeof cs.lastCompressToKey !== 'string') cs.lastCompressToKey = '';
    cs.summaryVersion = Math.max(0, Math.floor(Number(cs.summaryVersion) || 0));
    cs.schemaVersion = (typeof cs.schemaVersion === 'number' && cs.schemaVersion >= 1) ? Math.floor(cs.schemaVersion) : 1;
    // P08：事务状态机字段规范化（总结/压缩各自独立、状态枚举白名单、逐批次记录有界只留最近若干条）
    cs.summaryState = (cs.summaryState && typeof cs.summaryState === 'object' && !Array.isArray(cs.summaryState)) ? cs.summaryState : {};
    cs.summaryState = {
        status: TX_STATUS.includes(cs.summaryState.status) ? cs.summaryState.status : 'idle',
        pendingBatchId: typeof cs.summaryState.pendingBatchId === 'string' ? cs.summaryState.pendingBatchId : '',
        lastSuccessfulAt: Number(cs.summaryState.lastSuccessfulAt) || 0,
    };
    cs.compressionState = (cs.compressionState && typeof cs.compressionState === 'object' && !Array.isArray(cs.compressionState)) ? cs.compressionState : {};
    cs.compressionState = {
        status: TX_STATUS.includes(cs.compressionState.status) ? cs.compressionState.status : 'idle',
        lastCommittedArchiveId: typeof cs.compressionState.lastCommittedArchiveId === 'string' ? cs.compressionState.lastCommittedArchiveId : '',
    };
    if (!Array.isArray(cs.summaryTransactions)) cs.summaryTransactions = [];
    cs.summaryTransactions = cs.summaryTransactions.filter(t => t && typeof t.batchId === 'string' && t.batchId).slice(-TX_LIMIT);
    if (!Array.isArray(cs.compressionTransactions)) cs.compressionTransactions = [];
    cs.compressionTransactions = cs.compressionTransactions.filter(t => t && typeof t.batchId === 'string' && t.batchId).slice(-TX_LIMIT);
    // M06：归档条目校验（from/to 数字、text/raw 字符串、srcKeys 字符串数组、needsReview 布尔），
    // 旧归档没有 srcKeys 时保留空数组（不判失效、不清空原文）
    cs.summaryArchive = cs.summaryArchive.filter(e => e && e.id && typeof e.text === 'string' && e.text.trim()).map(e => ({
        id: e.id,
        at: Number(e.at) || Date.now(),
        from: (e.from == null || isNaN(e.from)) ? null : Number(e.from),
        to: (e.to == null || isNaN(e.to)) ? null : Number(e.to),
        text: e.text,
        raw: typeof e.raw === 'string' ? e.raw : '',
        rawSize: Number(e.rawSize) || 0,
        srcKeys: Array.isArray(e.srcKeys) ? e.srcKeys.filter(k => typeof k === 'string' && k).slice(0, 2000) : [],
        needsReview: !!e.needsReview,
        // 归档元数据必须随档保留（P1/R008/T011）：压缩写入的这些字段此前在重载时被白名单 map 丢掉，
        // 导致 modelId/token/版本/来源签名/归属身份永久缺失。旧归档缺字段给安全默认值，不判失效、不清空原文。
        sourceSignature: typeof e.sourceSignature === 'string' ? e.sourceSignature : '',
        summaryVersion: Math.max(0, Math.floor(Number(e.summaryVersion) || 0)),
        modelId: typeof e.modelId === 'string' ? e.modelId : '',
        inputTokenCount: Math.max(0, Math.floor(Number(e.inputTokenCount) || 0)),
        outputTokenCount: Math.max(0, Math.floor(Number(e.outputTokenCount) || 0)),
        status: typeof e.status === 'string' ? e.status : 'committed',
        characterId: typeof e.characterId === 'string' ? e.characterId : '',
        chatId: typeof e.chatId === 'string' ? e.chatId : '',
        createdAt: Number(e.createdAt) || (Number(e.at) || Date.now()),
    }));
    cs.compressKeep = (Number(cs.compressKeep) >= 2 && Number(cs.compressKeep) <= 200) ? Math.floor(Number(cs.compressKeep)) : 20;
    if (cs.compressBackupDownload === undefined) cs.compressBackupDownload = false;
    if (cs.autoCompress === undefined) cs.autoCompress = true;
    if (cs.historyRollup === undefined) cs.historyRollup = true;
    if (cs.storylineEnabled === undefined) cs.storylineEnabled = true;
    cs.autoCompressEvery = (Number(cs.autoCompressEvery) >= 10 && Number(cs.autoCompressEvery) <= 10000) ? Math.floor(Number(cs.autoCompressEvery)) : 100;
    if (typeof cs.storyTime !== 'string') cs.storyTime = '';
    if (cs.storyDay === undefined || cs.storyDay === null || isNaN(cs.storyDay)) cs.storyDay = null;
    else cs.storyDay = Number(cs.storyDay);
    if (typeof cs.storyPeriod !== 'string') cs.storyPeriod = '';
    if (typeof cs.storyLocation !== 'string') cs.storyLocation = '';
    {
        const pj = cs.pendingJump;
        if (pj && typeof pj === 'object' && Number.isFinite(Number(pj.day)) && cs.storyDay != null) {
            cs.pendingJump = {
                day: Number(pj.day),
                period: typeof pj.period === 'string' ? pj.period : '',
                location: typeof pj.location === 'string' ? pj.location : '',
                storyTime: typeof pj.storyTime === 'string' ? pj.storyTime : '',
                event: typeof pj.event === 'string' ? pj.event : '',
                recollection: !!pj.recollection,
                from: Number.isFinite(Number(pj.from)) ? Number(pj.from) : cs.storyDay,
                memIds: Array.isArray(pj.memIds) ? pj.memIds.filter(x => typeof x === 'string') : [],
            };
        } else cs.pendingJump = null;
    }
    if (cs.worldReminderShown === undefined) cs.worldReminderShown = false;
    if (typeof cs.worldBook !== 'string') cs.worldBook = '';
    if (typeof cs.archivedWorldBook !== 'string') cs.archivedWorldBook = '';
    if (cs.archiveVectorized === undefined) cs.archiveVectorized = false;
    if (!Array.isArray(cs.storylines)) cs.storylines = [];
    cs.storylines = cs.storylines.map(sl => ({
        id: typeof sl.id === 'string' ? sl.id : uid(),
        title: typeof sl.title === 'string' ? sl.title : '',
        kind: typeof sl.kind === 'string' ? sl.kind : '支线',
        status: typeof sl.status === 'string' ? sl.status : '进行中',
        summary: typeof sl.summary === 'string' ? sl.summary : '',
        goal: typeof sl.goal === 'string' ? sl.goal : '',
        startDay: (sl.startDay != null && Number.isFinite(Number(sl.startDay))) ? Number(sl.startDay) : (cs.storyDay != null ? cs.storyDay : null),
        lastDay: (sl.lastDay != null && Number.isFinite(Number(sl.lastDay))) ? Number(sl.lastDay) : (cs.storyDay != null ? cs.storyDay : null),
        src: typeof sl.src === 'string' ? sl.src : '',
        srcIdx: (sl.srcIdx == null || isNaN(sl.srcIdx)) ? null : Number(sl.srcIdx),
        srcSig: typeof sl.srcSig === 'string' ? sl.srcSig : '',
        needsReview: !!sl.needsReview,
    })).filter(sl => sl.title);
    if (!cs.semanticRecall || typeof cs.semanticRecall !== 'object' || Array.isArray(cs.semanticRecall)) cs.semanticRecall = {};
    cs.semanticRecall = {
        enabled: !!cs.semanticRecall.enabled,
        topK: (Number(cs.semanticRecall.topK) || 4),
        threshold: (cs.semanticRecall.threshold != null ? Number(cs.semanticRecall.threshold) : 0.25),
        queryTopK: (Number(cs.semanticRecall.queryTopK) || 20),
        charBudget: (cs.semanticRecall.charBudget != null && Number(cs.semanticRecall.charBudget) >= 0 ? Number(cs.semanticRecall.charBudget) : 1500),
        index: (cs.semanticRecall.index && typeof cs.semanticRecall.index === 'object' && !Array.isArray(cs.semanticRecall.index))
            ? { model: typeof cs.semanticRecall.index.model === 'string' ? cs.semanticRecall.index.model : '', items: (cs.semanticRecall.index.items && typeof cs.semanticRecall.index.items === 'object') ? cs.semanticRecall.index.items : {} }
            : { model: '', items: {} },
    };
    return cs;
}

// 指令列表规范化（兼容旧版纯字符串条目）
function normalizeInstructions(list) {
    if (!Array.isArray(list)) return [];
    return list.map(it => {
        if (typeof it === 'string') return it.trim() ? { id: uid(), text: it, enabled: true } : null;
        if (it && typeof it === 'object' && typeof it.text === 'string' && it.text.trim()) {
            return { id: typeof it.id === 'string' && it.id ? it.id : uid(), text: it.text, enabled: it.enabled !== false };
        }
        return null;
    }).filter(Boolean);
}

function normalizeWordList(list) {
    if (!Array.isArray(list)) return [];
    const out = [];
    for (const w of list) {
        if (typeof w !== 'string') continue;
        const v = w.trim();
        if (v && !out.includes(v)) out.push(v);
    }
    return out;
}

// 全局设置补全：屏蔽词/屏蔽开关（全局共用），指令按角色卡存放
function ensureGlobalPrefs(g) {
    if (!g.chars || typeof g.chars !== 'object' || Array.isArray(g.chars)) g.chars = {};
    if (!g.shared || typeof g.shared !== 'object' || Array.isArray(g.shared)) g.shared = {};
    g.shared.blockedWords = normalizeWordList(g.shared.blockedWords);
    g.shared.censorEnabled = g.shared.censorEnabled !== false;
    if (typeof g.shared.theme !== 'string') g.shared.theme = 'quiet';
    g.shared.introOff = g.shared.introOff === true; // 开屏动画：true = 用户点过「不再播放」
    if (!g.charPrefs || typeof g.charPrefs !== 'object' || Array.isArray(g.charPrefs)) g.charPrefs = {};
    return g;
}

function sharedPrefs() { return globalSettings.shared; }
function blockedWordList() { return globalSettings && globalSettings.shared ? globalSettings.shared.blockedWords : []; }
function censorOn() { return !!(globalSettings && globalSettings.shared && globalSettings.shared.censorEnabled); }

// 当前角色卡的指令（读：不存在返回空数组，不产生空条目；写：用 writableInstructions）
function instructionList() {
    if (!activeCharKey) return noCharPrefs.instructions;
    const p = globalSettings.charPrefs[activeCharKey];
    return p && Array.isArray(p.instructions) ? p.instructions : [];
}
function writableInstructions() {
    if (!activeCharKey) return noCharPrefs.instructions;
    let p = globalSettings.charPrefs[activeCharKey];
    if (!p || typeof p !== 'object') p = globalSettings.charPrefs[activeCharKey] = { instructions: [] };
    if (!Array.isArray(p.instructions)) p.instructions = [];
    return p.instructions;
}

// 旧版把屏蔽词/指令/屏蔽开关存在「每个聊天」里，新聊天会重置。这里一次性并入全局/角色级存储（取各聊天的并集），然后删掉旧字段。
// 只处理形如 avatar::/name::/group:: 的键；仍是旧版裸角色名的键留待 activateCharacter 转成唯一键后再迁。
function migrateLegacyPrefs(g) {
    let changed = false;
    let onCount = 0, offCount = 0;
    for (const [key, cs] of Object.entries(g.chars)) {
        if (!cs || typeof cs !== 'object') continue;
        if (!/^(avatar|name|group)::/.test(key)) continue;
        const hasWords = Array.isArray(cs.blockedWords);
        const hasInstr = Array.isArray(cs.instructions);
        const hasFlag = cs.censorEnabled !== undefined;
        if (!hasWords && !hasInstr && !hasFlag) continue;
        if (hasWords) {
            const words = normalizeWordList(cs.blockedWords);
            for (const w of words) if (!g.shared.blockedWords.includes(w)) g.shared.blockedWords.push(w);
            if (words.length) { if (cs.censorEnabled === false) offCount++; else onCount++; }
        }
        if (hasInstr) {
            const charKey = key.replace(/::(chat|integrity)::[\s\S]*$/, '');
            const mine = normalizeInstructions(cs.instructions);
            if (mine.length) {
                let p = g.charPrefs[charKey];
                if (!p || typeof p !== 'object') p = g.charPrefs[charKey] = { instructions: [] };
                p.instructions = normalizeInstructions(p.instructions);
                for (const it of mine) if (!p.instructions.some(x => x.text === it.text)) p.instructions.push(it);
            }
        }
        delete cs.blockedWords;
        delete cs.instructions;
        delete cs.censorEnabled;
        changed = true;
    }
    // 所有带屏蔽词的旧聊天都曾手动关闭屏蔽 → 保持关闭；否则按默认开启
    if (changed && offCount > 0 && onCount === 0 && !g.shared._migrated) g.shared.censorEnabled = false;
    if (changed) g.shared._migrated = true;
    return changed;
}

// 当前选中角色卡的名字（未选中返回空字符串）
function currentCharName() {
    if (this_chid !== undefined && characters && characters[this_chid] && characters[this_chid].name) {
        return String(characters[this_chid].name);
    }
    return '';
}

// 当前选中角色卡的唯一键：ST 里 avatar 是角色卡的唯一标识（同名不同图的两张卡 avatar 也不同）；无头像时退回 name
function currentCharKey() {
    if (this_chid !== undefined && characters && characters[this_chid]) {
        const c = characters[this_chid];
        if (c.avatar && c.avatar !== 'none') return 'avatar::' + c.avatar;
        if (c.name) return 'name::' + c.name;
    }
    // 群聊时 this_chid 为空：用群组 id 作键，避免所有群聊/无角色状态共用同一份数据
    if (this_chid === undefined && selected_group) return 'group::' + selected_group;
    return '';
}

// 当前聊天的唯一标识：ST 用 characters[this_chid].chat（当前聊天文件名，官方唯一标识）区分不同聊天；
// 取不到时退回 chat_metadata.integrity（聊天文件头里的 UUID，同样唯一且稳定）。
function currentChatId() {
    const c = (this_chid !== undefined && Array.isArray(characters) && characters[this_chid]) ? characters[this_chid] : null;
    if (c && typeof c.chat === 'string' && c.chat) return 'chat::' + c.chat;
    const cm = (typeof chat_metadata === 'object' && chat_metadata) ? chat_metadata : null;
    if (cm && cm.integrity) return 'integrity::' + cm.integrity;
    return '';
}

// 数据存储键：角色 + 聊天双维度，同一角色卡的不同聊天界面各自独立、互不串扰
function currentDataKey() {
    const ck = currentCharKey();
    const cid = currentChatId();
    return (ck && cid) ? (ck + '::' + cid) : ck;
}

function charData(key) {
    if (!globalSettings.chars[key]) globalSettings.chars[key] = freshCharSettings();
    return normalizeCharSettings(globalSettings.chars[key]);
}

// 切换到当前角色卡 + 当前聊天的数据（换角色/换聊天即换一套干净/对应的数据）
function activateCharacter() {
    activeChar = currentCharName();
    activeCharKey = currentCharKey();
    // 老版本按 name 存的数据 → 迁到唯一键下（每个角色一次）
    if (activeChar && activeCharKey && globalSettings.chars[activeChar] && !globalSettings.chars[activeCharKey]) {
        globalSettings.chars[activeCharKey] = normalizeCharSettings(globalSettings.chars[activeChar]);
        delete globalSettings.chars[activeChar];
        saveSettings();
    }
    // 挂起的旧版扁平数据：等角色真正可用时挂到该角色名下，避免启动时角色尚未加载导致丢数据
    if (pendingMigration && activeCharKey) {
        globalSettings.chars[activeCharKey] = normalizeCharSettings(pendingMigration);
        pendingMigration = null;
        saveSettings();
    }
    // 旧版「按角色」存的数据 → 迁到「按角色+聊天」键下；仅当当前聊天有历史才迁，空的新对话不迁（避免旧记忆带进新对话）
    const dataKey = currentDataKey();
    if (dataKey && dataKey !== activeCharKey && !globalSettings.chars[dataKey] && globalSettings.chars[activeCharKey]) {
        const hasHistory = Array.isArray(chat) && chat.some(m => m && typeof m.mes === 'string' && m.mes.trim() && !isSysMsg(m));
        if (hasHistory) {
            globalSettings.chars[dataKey] = normalizeCharSettings(globalSettings.chars[activeCharKey]);
            delete globalSettings.chars[activeCharKey];
            saveSettings();
        }
    }
    if (migrateLegacyPrefs(globalSettings)) saveSettings();
    // 没有任何可用的角色/群组时用一份不入库的临时数据，避免往 chars[''] 写脏条目
    settings = dataKey ? charData(dataKey) : (noCharSettings || (noCharSettings = normalizeCharSettings(freshCharSettings())));
}

function loadSettings() {
    extension_settings[extensionName] = extension_settings[extensionName] || {};
    const s = extension_settings[extensionName];

    // 摘要 API 与总结 API 合并为一份插件 API：老版本单独的 compressApi 若已配置、而 api 未配置，则并入 api
    if (s.compressApi && s.compressApi.url && s.compressApi.model && !(s.api && s.api.url && s.api.model)) {
        s.api = { ...(s.api || {}), ...s.compressApi };
    }
    delete s.compressApi;

    // 旧版扁平结构 → 新版按角色分组（迁移一次，挂到当前角色名下）
    if (s.chars === undefined) {
        const oldLong = Array.isArray(s.longMemories) ? s.longMemories : [];
        const oldPerm = Array.isArray(s.permanentMemories) ? s.permanentMemories : [];
        const migrated = {
            memories: Array.isArray(s.memories) ? s.memories : [],
            longMemories: [...oldPerm, ...oldLong], // 旧永久记忆并入长期
            memoryEnabled: s.memoryEnabled !== false,
            blockedWords: Array.isArray(s.blockedWords) ? s.blockedWords : [],
            censorEnabled: s.censorEnabled !== false,
            instructions: Array.isArray(s.instructions) ? s.instructions : [],
        };
        s.chars = {};
        const key = currentCharKey();
        if (key) {
            s.chars[key] = normalizeCharSettings(migrated);
        } else {
            // 角色卡此时尚未加载完成（currentCharKey 为空），先暂存，待 activateCharacter 挂到真实角色名下
            pendingMigration = migrated;
        }
        for (const k of ['memories', 'longMemories', 'permanentMemories', 'memoryEnabled', 'blockedWords', 'censorEnabled', 'instructions']) {
            delete s[k];
        }
    }
    ensureGlobalPrefs(s);
    ensureModelLayer(s);
    return s;
}
function saveSettings() { saveSettingsDebounced(); }
function uid() { return 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
function pad(n) { return String(n).padStart(2, '0'); }
function fmtTime(ts) {
    const d = new Date(ts);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------------- 模型调用（只用插件自带 API，未设置就直接报错，绝不回退到聊天 API） ----------------
function getApiCfg() {
    const r = extension_settings[extensionName] || {};
    return r.api || {};
}
function apiEndpoint(url) {
    url = String(url || '').trim().replace(/\/+$/, '');
    if (!url) return '';
    if (/\/chat\/completions$/i.test(url)) return url;
    if (!/\/(v\d+|api)(\/|$)/i.test(url)) {
        return url + '/v1/chat/completions';
    }
    return url + '/chat/completions';
}
// 把可能出现在报错里的密钥抹掉（报错会弹 toast / 进控制台，可能被截图或转发）
function redactSecrets(text, key) {
    let t = String(text == null ? '' : text);
    const k = String(key || '').trim();
    if (k.length >= 6) t = t.split(k).join('***');
    return t
        .replace(/Bearer\s+[A-Za-z0-9._~+\/=-]{6,}/gi, 'Bearer ***')
        .replace(/\b(sk|rk|pk|ak|key)-[A-Za-z0-9_*-]{6,}/gi, '$1-***')
        .replace(/([?&](?:key|api[_-]?key|token|access_token)=)[^&\s"']+/gi, '$1***')
        .replace(/("?(?:api[_-]?key|authorization|token)"?\s*[:=]\s*"?)[A-Za-z0-9._~+\/=-]{8,}/gi, '$1***');
}
// 错误文本 → 可安全展示的一小段（去 HTML 标签、折叠空白、抹密钥、截断）
function safeErrorText(e, key, max = 120) {
    const raw = (e && e.message) ? e.message : e;
    const t = redactSecrets(raw, key).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    return t.length > max ? t.slice(0, max) + '…' : t;
}
const LLM_TIMEOUT_MS = 120000; // 单次模型调用上限，防止请求挂起导致并发锁永远不释放
async function callCustomApi({ prompt, systemPrompt, cfg }) {
    const c = cfg || getApiCfg();
    const headers = { 'Content-Type': 'application/json' };
    if (c.key) headers.Authorization = 'Bearer ' + c.key.trim();
    const messages = [];
    if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
    messages.push({ role: 'user', content: prompt });
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), LLM_TIMEOUT_MS);
    let res;
    try {
        res = await fetch(apiEndpoint(c.url), {
            method: 'POST',
            headers,
            body: JSON.stringify({ model: c.model.trim(), messages, stream: false }),
            signal: ctrl.signal,
        });
    } catch (e) {
        if (e && e.name === 'AbortError') throw new Error('请求超时（' + Math.round(LLM_TIMEOUT_MS / 1000) + ' 秒）');
        throw new Error(safeErrorText(e, c.key) || '网络请求失败');
    } finally {
        clearTimeout(timer);
    }
    if (!res.ok) {
        const t = await res.text().catch(() => '');
        const detail = safeErrorText(t, c.key);
        throw new Error('HTTP ' + res.status + (detail ? ' ' + detail : ''));
    }
    const d = await res.json();
    const out = d && d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content;
    if (!out) throw new Error('返回内容为空');
    return out;
}
// 副 API：每个文本任务可单独设一个副提供方+模型（存在 modelRoot().fallbackBindings）。
// force=false 时只有勾了「自动切换」才返回；force=true 用于「测试」按钮，不管勾没勾都测副 API。
function getFallbackCfg(taskId, force) {
    const r = modelRoot();
    const f = r.fallbackBindings && r.fallbackBindings[taskId];
    if (!f || (!f.auto && !force) || !f.providerId || !f.modelId) return null;
    const p = findProvider(f.providerId);
    if (!p || !p.baseUrl || p.enabled === false) return null;
    const primary = getTaskCfg(taskId);
    if (primary.providerId === p.id && primary.model === f.modelId) return null; // 副 = 主，换了也没意义
    return { url: p.requestEndpoint || p.baseUrl, key: p.key || '', model: f.modelId, providerId: p.id };
}
// 主 API 调用；主失败（超时 / HTTP 错误 / 返回为空）且该任务开了自动切换，就用副 API 再试一次（只试一次）。
// 两边都失败时错误信息里带上两边的原因，方便判断是哪一家的问题。
async function callTaskWithFallback(taskId, { prompt, systemPrompt }) {
    const primary = getTaskCfg(taskId);
    try {
        return await callCustomApi({ prompt, systemPrompt, cfg: primary });
    } catch (e1) {
        const fb = getFallbackCfg(taskId, false);
        if (!fb) throw e1;
        const why = safeErrorText(e1, primary.key);
        try {
            const out = await callCustomApi({ prompt, systemPrompt, cfg: fb });
            toastr.info('主 API 失败（' + why + '），已自动改用副 API「' + fb.model + '」完成', undefined, { timeOut: 8000 });
            return out;
        } catch (e2) {
            throw new Error('主 API 失败：' + why + '；副 API 也失败：' + safeErrorText(e2, fb.key));
        }
    }
}
async function callLLM({ prompt, systemPrompt }) {
    if (!taskConfigured('memory_summary')) {
        throw new Error('未配置「记忆总结」模型（不会回退到聊天 API）');
    }
    return callTaskWithFallback('memory_summary', { prompt, systemPrompt });
}

// ---------------- Token 预算模块（Phase 3，纯逻辑，可离线测试） ----------------
// 现在总结/压缩都按「字符数」截断，不是 token。这里落地按 token 的预算、估算、分段与触发判定。
// 未接真实 tokenizer 前一律走保守估算并标记 estimated=true（文档要求：字符数 ≠ token 数，需区分语言/代码）。
const TOKEN_EST = {
    cjkPerChar: 1.0,       // 中文/全角：1 字 ≈ 1 token（真实约 1.5~2 字/token，这里往高估，宁可少发也不超预算）
    latinPerToken: 4,      // 英文/数字/代码：约 4 字符 1 token
    overheadPerMessage: 4, // 每条消息的 role/分隔符等固定开销
};
function countTokens(text) {
    const t = String(text == null ? '' : text);
    if (!t) return { tokens: 0, estimated: true };
    let cjk = 0, latin = 0, other = 0;
    for (const ch of t) {
        const code = ch.codePointAt(0);
        if ((code >= 0x4E00 && code <= 0x9FFF) || (code >= 0x3000 && code <= 0x30FF) || (code >= 0xFF00 && code <= 0xFFEF) || (code >= 0x3400 && code <= 0x4DBF)) cjk++;
        else if (ch === ' ' || ch === '\n' || ch === '\t' || ch === '\r') other++;
        else if (/[A-Za-z0-9]/.test(ch)) latin++;
        else other++;
    }
    const tokens = cjk + Math.ceil(latin / TOKEN_EST.latinPerToken) + Math.ceil(other / TOKEN_EST.latinPerToken);
    return { tokens, estimated: true };
}
function sumMessageTokens(items) {
    // items: [{ text }] 或 [{ m:{ mes } }]；返回总 token（含每条消息固定开销）
    let total = 0;
    for (const it of items) {
        const text = it && typeof it.text === 'string' ? it.text : (it && it.m && typeof it.m.mes === 'string' ? it.m.mes : '');
        total += countTokens(text).tokens + TOKEN_EST.overheadPerMessage;
    }
    return { tokens: total, estimated: true };
}
// 把 0=自动 的预算字段解析成具体数字。modelContextTokens=任务模型上下文上限（未知传 0）。
// 已知上下文时：预留 ≥ 上下文15%、输出 ≥ 上下文20%，输入 = 上下文 − 预留 − 输出；未知时 0 保持 0 且 estimated=true。
function resolveTokenBudget(budget, modelContextTokens) {
    const b = budget || {};
    const ctx = Math.max(0, Math.floor(Number(modelContextTokens) || 0));
    const hasCtx = ctx > 0;
    const num = (v, def) => { const n = Math.floor(Number(v)); return n > 0 ? n : def; };
    const reserved = hasCtx ? num(b.reservedContextTokens, Math.max(256, Math.floor(ctx * 0.15))) : num(b.reservedContextTokens, 0);
    const output = hasCtx ? num(b.outputTokenBudget, Math.max(256, Math.floor(ctx * 0.2))) : num(b.outputTokenBudget, 0);
    const available = hasCtx ? Math.max(0, ctx - reserved - output) : 0;
    const input = hasCtx ? (Number(b.inputTokenBudget) > 0 ? Math.min(available, Math.floor(Number(b.inputTokenBudget))) : available) : num(b.inputTokenBudget, 0);
    const maxChunk = hasCtx ? num(b.maxChunkTokens, Math.max(512, Math.floor(input * 0.5))) : num(b.maxChunkTokens, 0);
    const target = hasCtx ? num(b.summaryTargetTokens, Math.max(200, Math.floor(ctx * 0.1))) : num(b.summaryTargetTokens, 0);
    const overlap = Math.max(0, Math.floor(Number(b.overlapTokens) || 0));
    const ratio = Math.min(1, Math.max(0, Number(b.summaryTriggerRatio) || 0.8));
    return { input, output, reserved, maxChunk, overlap, target, ratio, estimated: !hasCtx, modelContext: ctx };
}
// 未处理历史 token 数是否达到触发摘要的阈值：pendingTokens ≥ 可用输入预算 input × 触发比例。
// budget 是 resolveTokenBudget 的结果（已把输入预算按上下文补全）；未知上下文（estimated）一律 false，退回每 N 轮。
function shouldTriggerSummary(pendingTokens, budget) {
    const b = budget || {};
    if (b.estimated !== false) return false; // 未知上下文：token 触发不可用，退回每 N 轮
    const input = Math.max(0, Math.floor(Number(b.input) || 0));
    if (input <= 0) return false;
    const ratio = Math.min(1, Math.max(0, Number(b.ratio) || 0.8));
    return Math.max(0, Math.floor(Number(pendingTokens) || 0)) >= input * ratio;
}
// 按 token 预算把消息切成连续、不切断单条消息的块。overlapTokens > 0 时新块开头带上上一块末尾若干条
// 作为上下文重叠（这些条目标 overlap:true，供增量合并识别、不重复记账）。单条超预算也不切断，独占一块。
function chunkMessagesByTokenBudget(items, opts) {
    const max = Math.max(1, Math.floor(Number(opts.maxChunkTokens) || 0));
    const overlap = Math.max(0, Math.floor(Number(opts.overlapTokens) || 0));
    const tokOf = (it) => {
        const text = it && typeof it.text === 'string' ? it.text : '';
        return countTokens(text).tokens + TOKEN_EST.overheadPerMessage;
    };
    const chunks = [];
    let cur = { items: [], tokens: 0 };
    const push = () => { if (cur.items.length) chunks.push({ items: cur.items, tokens: cur.tokens }); };
    for (const it of items) {
        const tok = tokOf(it);
        if (cur.items.length && cur.tokens + tok > max) {
            push();
            cur = { items: [], tokens: 0 };
            if (overlap > 0) {
                const prev = chunks[chunks.length - 1];
                let o = 0;
                const back = [];
                for (let k = prev.items.length - 1; k >= 0 && o < overlap; k--) {
                    const bk = prev.items[k];
                    back.unshift({ ...bk, overlap: true });
                    o += tokOf(bk);
                }
                // 整块都当重叠等于重复处理一遍，无意义——只保留真子集
                if (back.length && back.length < prev.items.length) { cur.items = back; cur.tokens = o; }
            }
        }
        cur.items.push(it);
        cur.tokens += tok;
    }
    push();
    return chunks;
}
// 文本按 token 预算截断（单条消息超预算时的兜底，不整条丢弃）。二分定位最长可装前缀，保守高估。
function truncateTextToTokens(text, maxTokens) {
    const t = String(text == null ? '' : text);
    if (!maxTokens || maxTokens <= 0) return t;
    if (countTokens(t).tokens <= maxTokens) return t;
    let lo = 0, hi = t.length;
    while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (countTokens(t.slice(0, mid)).tokens <= maxTokens) lo = mid;
        else hi = mid - 1;
    }
    return t.slice(0, lo);
}
// 总结窗口按预算拼正文：最早一条 + 最新两条一定保留，中间从新往旧取、超预算省略更早的。
// ---------------- 摘要前清洗：剔除思维链、状态栏、HTML ----------------
// 只作用于「发给摘要模型的文本」，聊天正文一个字不动。状态栏 / HTML 往往占一层的大半，剔掉能明显省摘要额度、也让摘要更干净。
const CLEAN_TAGS_DEFAULT = 'think,thinking,reasoning,thought,details,style,script,status,statusbar,status_block,statusblock,UpdateVariable,variable,state,tableEdit,table';
function cleanTagList() {
    const raw = (settings && typeof settings.cleanTags === 'string') ? settings.cleanTags : CLEAN_TAGS_DEFAULT;
    return raw.split(/[,，\s]+/).map(t => t.trim().replace(/[^\w\u4e00-\u9fa5-]/g, '')).filter(Boolean);
}
function cleanForSummary(text) {
    let t = String(text == null ? '' : text);
    if (!settings || settings.cleanForSummary === false) return t.trim();
    for (const tag of cleanTagList()) {
        t = t.replace(new RegExp('<' + tag + '(\\s[^>]*)?>[\\s\\S]*?</' + tag + '>', 'gi'), ' '); // 整块去掉（含内容）
        t = t.replace(new RegExp('</?' + tag + '(\\s[^>]*)?/?>', 'gi'), ' ');                           // 落单的开/闭标签
    }
    t = t.replace(/<!--[\s\S]*?-->/g, ' ');       // HTML 注释
    t = t.replace(/```[\s\S]*?```/g, ' ');        // 围栏代码块（状态栏常放在里面）
    t = t.replace(/<\/?[a-zA-Z][^>]*>/g, '');       // 其余 HTML 标签只去标签、留文字（<content>/<p> 这类包裹正文的）
    t = t.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    t = t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
    return t.trim();
}

// budgetTokens=可用输入 token 预算；传 0（未知上下文）退化为按 maxChars 字符截断（旧行为）。
function buildSummaryWindowBudgeted(sel, budgetTokens, maxChars) {
    const tokMode = budgetTokens > 0;
    const cap = tokMode ? budgetTokens : Math.max(1, Math.floor(Number(maxChars) || 1));
    const buildLine = (x) => {
        const text = (x.m && typeof x.m.mes === 'string') ? cleanForSummary(x.m.mes) : '';
        const head = '【第' + (x.i + 1) + '楼】' + (x.m.name || (x.m.is_user ? '用户' : '角色')) + '：';
        const bodyCap = Math.max(1, cap - countTokens(head).tokens - (tokMode ? TOKEN_EST.overheadPerMessage : 0));
        const body = tokMode ? truncateTextToTokens(text, bodyCap) : (text.length > bodyCap ? text.slice(0, bodyCap) : text);
        return head + body;
    };
    const costOf = (line) => tokMode ? countTokens(line).tokens + TOKEN_EST.overheadPerMessage : line.length;
    const firstLine = buildLine(sel[0]);
    const lines = [];
    let used = costOf(firstLine);
    for (let k = sel.length - 1; k >= 1; k--) {
        const line = buildLine(sel[k]);
        const cost = costOf(line);
        if (lines.length >= 2 && used + cost > cap) break;
        lines.unshift(line);
        used += cost;
    }
    lines.unshift(firstLine);
    return { transcript: lines.join('\n\n'), count: lines.length, total: sel.length };
}
// 某任务当前所选模型的上下文上限（0=未知）。取任务绑定提供方的 contextTokens（用户自填），旧配置无此信息回 0。
function getTaskModelContext(taskId) {
    const b = modelBindingOf(taskId);
    if (b && b.providerId) {
        const p = findProvider(b.providerId);
        if (p && p.baseUrl) return Math.max(0, Math.floor(Number(p.contextTokens) || 0));
    }
    return 0;
}
// 消息内容签名：messageSig 只对重roll/删除（swipe_id/时间戳变化）敏感，检测不到「原地编辑正文」。
// 两者一起用才能覆盖文档里 message_edited 场景（Phase 4 历史范围校验会用到）。
function contentSignature(text) {
    const t = String(text == null ? '' : text)
        .replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
    return t ? String(getStringHash(t)) : '';
}
// 组装 summary_structure 的来源/签名/模型/token 元数据（随记忆与归档记录存，用于追溯与内容改动校验）
function summaryMeta(sel, result, taskId) {
    const keys = (sel || []).map(x => messageSig(x.m));
    const joined = (sel || []).map(x => (x.m && typeof x.m.mes === 'string' ? x.m.mes : '')).join('\n');
    const cfg = getTaskCfg(taskId || 'memory_summary');
    return {
        sourceMessageKeys: keys,
        sourceSignature: contentSignature(joined),
        modelId: (cfg && cfg.model ? String(cfg.model) : ''),
        inputTokenCount: sumMessageTokens((sel || []).map(x => ({ text: x.m && typeof x.m.mes === 'string' ? x.m.mes : '' }))).tokens,
        outputTokenCount: countTokens(String(result || '')).tokens,
    };
}

// ---------------- 模型管理（Phase 5+6）：独立提供方 + 模型发现 + 任务级自动选择 ----------------
const TASK_IDS = ['memory_summary', 'embedding', 'incremental_digest'];
const TASK_LABELS = { memory_summary: '记忆总结', embedding: '向量', incremental_digest: '摘要' };
const MODEL_LIST_TTL = 15 * 60 * 1000; // 模型列表缓存 15 分钟
const EMBED_HINT = /embed|bge|e5-|text-embedding|jina|m3e|gte-|sentence/i;
const CAP_KEYS = ['chatCompletion', 'longContext', 'structuredOutput', 'embedding', 'tokenCounting', 'streaming'];

function modelRoot() { return extension_settings[extensionName] || {}; }
function findProvider(id) { const r = modelRoot(); return (Array.isArray(r.providers) ? r.providers : []).find(p => p && p.id === id) || null; }

// 全局设置层（区别于每个角色档的 cs.schemaVersion）：首次跑新代码时从旧 api/embedApi 播种提供方，并标记版本 2
function ensureModelLayer(s) {
    if (!s || typeof s !== 'object') return;
    if (!Array.isArray(s.providers)) {
        s.providers = [];
        const api = s.api || {};
        if (api && api.url) s.providers.push({ id: 'legacy_chat', name: '插件 API', baseUrl: api.url, key: api.key || '', protocol: 'openai', modelListEndpoint: '', requestEndpoint: '', embeddingEndpoint: '', contextTokens: 0, timeout: 0, retryPolicy: {}, enabled: true });
        const ea = s.embedApi || {};
        if (ea && ea.url) s.providers.push({ id: 'legacy_embed', name: 'embeddings API', baseUrl: ea.url, key: ea.key || '', protocol: 'openai', modelListEndpoint: '', requestEndpoint: '', embeddingEndpoint: '', contextTokens: 0, timeout: 0, retryPolicy: {}, enabled: true });
    }
    if (!s.taskBindings || typeof s.taskBindings !== 'object') s.taskBindings = {};
    if (!s.modelCache || typeof s.modelCache !== 'object') s.modelCache = {};
    if (!(s.schemaVersion >= 2)) s.schemaVersion = 2;
}

// 任务 → 解析后的 API 配置（有任务绑定用绑定，否则回退旧全局 api/embedApi，向后兼容）
function getTaskCfg(taskId) {
    const r = modelRoot();
    const b = r.taskBindings && r.taskBindings[taskId];
    if (b && b.providerId && b.modelId) {
        const p = findProvider(b.providerId);
        if (p && p.baseUrl) {
            const base = taskId === 'embedding' ? (p.embeddingEndpoint || p.baseUrl) : (p.requestEndpoint || p.baseUrl);
            return { url: base, key: p.key || '', model: b.modelId, providerId: p.id };
        }
    }
    if (taskId === 'embedding') return getEmbedCfg();
    return getApiCfg();
}

// 任务是否已配齐可调用（地址 + 模型）。有任务绑定看绑定，否则回退旧全局配置。
function taskConfigured(taskId) {
    const c = getTaskCfg(taskId);
    return !!(c && c.url && c.model);
}

// 能力检测：只认服务端明确返回的能力或 id 明确暗示 embedding；其余一律 unknown（不得臆测为支持）
function detectCapabilities(model) {
    const id = String((model && (model.id || model.model)) || '').toLowerCase();
    const c = {};
    for (const k of CAP_KEYS) c[k] = 'unknown';
    if (EMBED_HINT.test(id)) c.embedding = 'confirmed';
    const caps = model && (model.capabilities || model.caps || model.supports);
    if (Array.isArray(caps)) { for (const k of caps) if (CAP_KEYS.includes(k)) c[k] = 'confirmed'; }
    else if (caps && typeof caps === 'object') { for (const k of CAP_KEYS) if (caps[k] === true) c[k] = 'confirmed'; }
    return c;
}

// 纯打分（可测）：无能力数据时只做「embedding 任务要 embedding 模型、对话任务排除 embedding 模型」的弱过滤，
// 不凭模型名/厂商/参数量论优劣（文档明确禁止）。
function scoreModelForTask(modelId, capabilities, taskId) {
    const caps = capabilities || {};
    const id = String(modelId || '').toLowerCase();
    if (taskId === 'embedding') {
        if (caps.embedding === 'confirmed') return 2;
        if (EMBED_HINT.test(id)) return 1;
        return 0;
    }
    if (caps.embedding === 'confirmed') return 0; // embedding 模型不适合对话类任务
    return 1;
}

// 拉取提供方的完整模型列表：去重、校验、保留原始 id，缓存（含来源/更新时间/失效），失败抛错但不改现有配置
async function fetchModelList(providerId) {
    const p = findProvider(providerId);
    if (!p || !p.baseUrl) throw new Error('提供方未配置地址');
    const base = String(p.baseUrl).trim().replace(/\/+$/, '');
    const endpoint = String(p.modelListEndpoint || (base + '/models')).trim();
    const headers = {};
    if (p.key) headers.Authorization = 'Bearer ' + String(p.key).trim();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 30000);
    let res;
    try { res = await fetch(endpoint, { headers, signal: ctrl.signal }); }
    catch (e) { clearTimeout(timer); throw new Error(safeErrorText(e, p.key) || '拉取模型列表失败'); }
    clearTimeout(timer);
    if (!res.ok) { const t = await res.text().catch(() => ''); throw new Error('HTTP ' + res.status + (t ? ' ' + safeErrorText(t, p.key) : '')); }
    const d = await res.json().catch(() => ({}));
    const raw = (d && Array.isArray(d.data)) ? d.data : (Array.isArray(d) ? d : []);
    const seen = new Set();
    const list = raw.map(m => {
        const id = (m && typeof m.id === 'string') ? m.id : (m && typeof m === 'string' ? m : '');
        if (!id) return null;
        return { id, capabilities: detectCapabilities(m && typeof m === 'object' ? m : { id }) };
    }).filter(Boolean).filter(m => { if (seen.has(m.id)) return false; seen.add(m.id); return true; });
    const r = modelRoot();
    r.modelCache = r.modelCache || {};
    r.modelCache[providerId] = { list, updatedAt: Date.now(), source: endpoint, expiresAt: Date.now() + MODEL_LIST_TTL };
    saveSettings();
    return list;
}

// 任务级自动选型：在已缓存的候选里按分数选最高，记录 provider/model/原因/能力证据/更新时间；
// 无合适候选（如对话任务只剩 embedding 模型）返回 null，不臆造。手动覆盖 = 不自动调用本函数即可。
function autoSelectModel(taskId) {
    const r = modelRoot();
    const providers = Array.isArray(r.providers) ? r.providers : [];
    const candidates = [];
    for (const p of providers) {
        if (p.enabled === false) continue;
        const cached = r.modelCache && r.modelCache[p.id];
        const list = (cached && Array.isArray(cached.list)) ? cached.list : [];
        for (const m of list) candidates.push({ providerId: p.id, modelId: m.id, capabilities: m.capabilities || detectCapabilities({ id: m.id }) });
    }
    let best = null;
    for (const c of candidates) {
        const s = scoreModelForTask(c.modelId, c.capabilities, taskId);
        if (!best || s > best.score) best = { ...c, score: s };
    }
    if (!best || best.score <= 0) return null;
    r.taskBindings = r.taskBindings || {};
    r.taskBindings[taskId] = {
        providerId: best.providerId,
        modelId: best.modelId,
        mode: 'auto',
        reason: taskId === 'embedding' ? '按 embedding 能力筛选' : '按对话能力筛选（能力数据未知，取列表首选）',
        capabilities: best.capabilities,
        updatedAt: Date.now(),
    };
    saveSettings();
    return r.taskBindings[taskId];
}

// ---------------- 模型管理页渲染（Phase 7） ----------------
function modelBindingOf(taskId) {
    const r = modelRoot();
    return (r.taskBindings && r.taskBindings[taskId]) || null;
}
// 某任务当前生效配置：优先任务绑定（提供方+模型），否则回退旧全局 api/embedApi
function modelEffectiveCfg(taskId) {
    const b = modelBindingOf(taskId);
    if (b && b.providerId && b.modelId) {
        const p = findProvider(b.providerId);
        if (p && p.baseUrl) return { via: 'binding', provider: p, model: b.modelId, mode: b.mode || 'manual', binding: b };
    }
    const c = getTaskCfg(taskId);
    return { via: 'legacy', provider: null, model: c.model || '', mode: 'legacy', binding: null };
}
// 三个任务的线稿小图：记忆总结=摊开的书 / 向量=节点图 / 摘要=叠起的纸
const TASK_GLYPHS = {
    memory_summary: '<path d="M4 9c5-2 10-2 15 1v22c-5-3-10-3-15-1zM36 9c-5-2-10-2-15 1v22c5-3 10-3 15-1z"/><path d="M8 15h7M8 19h7M8 23h5M25 15h7M25 19h7"/>',
    embedding: '<circle cx="9" cy="11" r="3"/><circle cx="30" cy="8" r="3"/><circle cx="20" cy="22" r="4"/><circle cx="8" cy="32" r="3"/><circle cx="33" cy="30" r="3"/><path d="M11.5 12.8l5.5 6.4M27.6 9.8l-5.2 9M10.3 29.8l6.6-5.2M23.6 24.4l7 4.4"/>',
    incremental_digest: '<path d="M6 12l14-6 14 6-14 6z"/><path d="M6 19l14 6 14-6M6 26l14 6 14-6"/>',
};
const TASK_CODES = { memory_summary: 'MEMORY', embedding: 'VECTOR', incremental_digest: 'DIGEST' };

function renderModelOverview() {
    const el = $('#st-serendipity .st-sd__mview[data-mview-pane="overview"]');
    if (!el.length) return;
    const cards = TASK_IDS.map((taskId, n) => {
        const eff = modelEffectiveCfg(taskId);
        const state = eff.via === 'binding' ? 'bound' : (eff.model ? 'legacy' : 'empty');
        const stateLabel = { bound: '已绑定', legacy: '回退旧配置', empty: '未配置' }[state];
        const src = eff.via === 'binding'
            ? '提供方「' + escapeHtml(eff.provider.name || eff.provider.id) + '」' + (eff.mode === 'auto' ? ' · 自动选择' : ' · 手动绑定')
            : '旧配置（' + (taskId === 'embedding' ? 'embeddings API / 插件 API' : '插件 API') + '）';
        return '<div class="st-sd__mcard is-' + state + '">'
            + '<div class="st-sd__mcard-k"><span>' + String(n + 1).padStart(2, '0') + ' · ' + TASK_CODES[taskId] + '</span><span class="st-sd__mcard-state">' + stateLabel + '</span></div>'
            + '<svg class="st-sd__mcard-glyph" viewBox="0 0 40 40" aria-hidden="true">' + TASK_GLYPHS[taskId] + '</svg>'
            + '<div class="st-sd__mcard-name">' + TASK_LABELS[taskId] + '</div>'
            + '<div class="st-sd__mcard-model">' + (eff.model ? escapeHtml(eff.model) : '— 未配置 —') + '</div>'
            + '<div class="st-sd__mcard-src">' + src + '</div>'
            + '<div class="st-sd__mcard-foot">'
            + '<button type="button" class="st-sd__mbtn st-sd__mauto" data-task="' + taskId + '">自动选择</button>'
            + '<button type="button" class="st-sd__mbtn st-sd__mgo" data-mview="' + taskId + '">设置<svg viewBox="0 0 18 8" aria-hidden="true"><path d="M0 4h16M13 1l3 3-3 3"/></svg></button>'
            + '</div></div>';
    }).join('');
    el.html(sdSec('01', '任务与模型', TASK_IDS.length + ' 个任务')
        + '<div class="st-sd__mcards">' + cards + '</div>'
        + '<div class="st-sd__hint">「记忆总结」跑自动记忆、「向量」跑语义召回、「摘要」跑区间摘要与日记，三者地址/Key/模型互相独立。没单独绑定就回退旧配置。自动选择只按「能力」筛选：向量任务要 embedding 模型，对话任务排除 embedding 模型；模型列表里没有能力信息时不会臆测，只按列表顺序取首选。</div>');
}
function renderTaskEditor(taskId) {
    const el = $('#st-serendipity .st-sd__mview[data-mview-pane="' + taskId + '"]');
    if (!el.length) return;
    const r = modelRoot();
    const providers = Array.isArray(r.providers) ? r.providers : [];
    const eff = modelEffectiveCfg(taskId);
    const b = modelBindingOf(taskId);
    const provOpts = providers.map(p => '<option value="' + escapeHtml(p.id) + '"' + (b && b.providerId === p.id ? ' selected' : '') + '>' + escapeHtml(p.name || p.id) + (p.enabled === false ? '（停用）' : '') + '</option>').join('');
    const curProvider = b && findProvider(b.providerId) ? b.providerId : (providers[0] ? providers[0].id : '');
    const cached = (curProvider && r.modelCache && r.modelCache[curProvider] && Array.isArray(r.modelCache[curProvider].list)) ? r.modelCache[curProvider].list : [];
    const dlOpts = cached.map(m => '<option value="' + escapeHtml(m.id) + '"></option>').join('');
    // 副 API（仅文本任务）：主失败时可自动改用它重试一次
    const fb = (taskId !== 'embedding' && r.fallbackBindings && r.fallbackBindings[taskId]) || null;
    const fbBlock = taskId === 'embedding' ? '' :
        '<div class="st-sd__mform st-sd__mform--fallback">'
        + '<div class="st-sd__mrow"><div class="st-sd__mrow-main">'
        + '<span class="st-sd__mrow-model">副 API：' + (fb ? escapeHtml(fb.modelId) : '（未设置）') + '</span>'
        + '<span class="st-sd__mrow-src">' + (fb ? (fb.auto ? '主失败时自动启用' : '仅手动测试，不自动切换') : '') + '</span></div></div>'
        + '<label class="st-sd__mform-row"><span class="st-sd__mform-name">副提供方</span><select class="st-sd__fprov" data-task="' + taskId + '">' + providers.map(p => '<option value="' + escapeHtml(p.id) + '"' + (fb && fb.providerId === p.id ? ' selected' : '') + '>' + escapeHtml(p.name || p.id) + '</option>').join('') + '</select></label>'
        + '<label class="st-sd__mform-row"><span class="st-sd__mform-name">副模型</span><input type="text" class="st-sd__fmodel" data-task="' + taskId + '" value="' + (fb ? escapeHtml(fb.modelId) : '') + '" placeholder="副模型名（可与主模型不同）" autocomplete="off"></label>'
        + '<label class="st-sd__mform-row"><span class="st-sd__mform-name">自动切换</span><input type="checkbox" class="st-sd__fauto" data-task="' + taskId + '"' + (fb && fb.auto ? ' checked' : '') + '> 主 API 失败（超时 / 报错 / 返回为空）时，自动改用副 API 重试一次（会多花一次副 API 的额度）</label>'
        + '<div class="st-sd__mform-row st-sd__mform-btns">'
        + '<button type="button" class="st-sd__mbtn st-sd__fbind" data-task="' + taskId + '">保存副 API</button>'
        + '<button type="button" class="st-sd__mbtn st-sd__fclear" data-task="' + taskId + '"' + (fb ? '' : ' disabled') + '>清除副 API</button></div></div>';
    el.html(sdSec(String(TASK_IDS.indexOf(taskId) + 1).padStart(2, '0'), TASK_LABELS[taskId] + '任务', TASK_CODES[taskId])
        + '<div class="st-sd__mrow"><div class="st-sd__mrow-main">'
        + '<span class="st-sd__mrow-model">当前：' + (eff.model ? escapeHtml(eff.model) : '（未配置）') + '</span>'
        + '<span class="st-sd__mrow-src">' + (eff.via === 'binding' ? '已绑定提供方' : '回退旧配置') + '</span></div></div>'
        + '<div class="st-sd__mform">'
        + '<label class="st-sd__mform-row"><span class="st-sd__mform-name">提供方</span><select class="st-sd__mprov" data-task="' + taskId + '">' + provOpts + '</select></label>'
        + '<label class="st-sd__mform-row"><span class="st-sd__mform-name">模型</span><input type="text" class="st-sd__mmodel" data-task="' + taskId + '" list="st-sd__mmodel-dl-' + taskId + '" value="' + (b ? escapeHtml(b.modelId) : '') + '" placeholder="模型名（可手填，或先拉取列表）" autocomplete="off"><datalist id="st-sd__mmodel-dl-' + taskId + '">' + dlOpts + '</datalist></label>'
        + '<div class="st-sd__mform-row st-sd__mform-btns">'
        + '<button type="button" class="st-sd__mbtn st-sd__mfetch" data-task="' + taskId + '">拉取模型列表</button>'
        + '<button type="button" class="st-sd__mbtn st-sd__mbind" data-task="' + taskId + '">绑定</button>'
        + '<button type="button" class="st-sd__mbtn st-sd__mauto" data-task="' + taskId + '">自动选择</button>'
        + '<button type="button" class="st-sd__mbtn st-sd__mclear" data-task="' + taskId + '"' + (b ? '' : ' disabled') + '>清除绑定</button></div></div>'
        + fbBlock
        + '<div class="st-sd__hint">' + (taskId === 'embedding' ? '向量任务需要 embedding 模型（别填对话模型）。' : '对话类任务：别选 embedding 模型。') + '绑定后，这个任务只走这里选的提供方+模型，不再回退旧配置。</div>');
}
function renderModelProviders() {
    const el = $('#st-serendipity .st-sd__mview[data-mview-pane="providers"]');
    if (!el.length) return;
    const r = modelRoot();
    const providers = Array.isArray(r.providers) ? r.providers : [];
    const rows = providers.map(p => {
        const n = (r.modelCache && r.modelCache[p.id] && Array.isArray(r.modelCache[p.id].list)) ? r.modelCache[p.id].list.length : 0;
        return '<div class="st-sd__mrow"><div class="st-sd__mrow-main">'
            + '<span class="st-sd__mrow-name">' + escapeHtml(p.name || p.id) + '</span>'
            + '<span class="st-sd__mrow-src">' + escapeHtml(p.baseUrl || '') + (p.enabled === false ? '（已停用）' : '') + (n ? ' · 已缓存 ' + n + ' 个模型' : '') + ((p.contextTokens | 0) > 0 ? ' · 上下文 ' + (p.contextTokens | 0) : '') + '</span></div>'
            + '<div class="st-sd__mrow-actions"><button type="button" class="st-sd__mbtn st-sd__mprov-fetch" data-provider="' + escapeHtml(p.id) + '">拉取模型</button>'
            + '<button type="button" class="st-sd__mbtn st-sd__mprov-del" data-provider="' + escapeHtml(p.id) + '">删除</button></div></div>';
    }).join('');
    el.html(sdSec('01', 'API 提供方', providers.length + ' 个')
        + '<div class="st-sd__mrows">' + (rows || '<div class="st-sd__hint">还没有提供方。</div>') + '</div>'
        + sdSec('02', '添加提供方')
        + '<div class="st-sd__mform">'
        + '<label class="st-sd__mform-row"><span class="st-sd__mform-name">名称</span><input type="text" class="st-sd__mprov-name" placeholder="如 中转站 / 硅基"></label>'
        + '<label class="st-sd__mform-row"><span class="st-sd__mform-name">Base URL</span><input type="text" class="st-sd__mprov-url" placeholder="https://api.example.com/v1（OpenAI 兼容，地址到 /v1）" autocomplete="off"></label>'
        + '<label class="st-sd__mform-row"><span class="st-sd__mform-name">API Key</span><input type="password" class="st-sd__mprov-key" placeholder="可选" autocomplete="new-password" spellcheck="false"></label>'
        + '<label class="st-sd__mform-row"><span class="st-sd__mform-name">上下文上限</span><input type="number" class="st-sd__mprov-ctx" placeholder="可选，如 8192 / 128000（0=未知）" min="0" step="1"></label>'
        + '<div class="st-sd__mform-row st-sd__mform-btns"><button type="button" class="st-sd__mbtn st-sd__mprov-add">添加</button></div></div>'
        + '<div class="st-sd__hint">Key 明文存在酒馆设置里（所有角色共用），不会写进备份文件；共用/公开的酒馆实例请不要填你自己的 Key。首次跑新版本会自动把旧的「插件 API / embeddings API」播种成 legacy_chat / legacy_embed 两个提供方。</div>');
}

// ---------------- 模型选择弹窗 ----------------
// 拉取到模型列表后弹窗让用户直接点选模型，点中即绑定到该任务（替代手填模型名的老流程）。

// 把某任务绑定到「提供方+模型」，随后重渲染任务编辑页与总览
function bindModelToTask(taskId, providerId, modelId, reason) {
    const r = modelRoot();
    r.taskBindings = r.taskBindings || {};
    r.taskBindings[taskId] = { providerId, modelId, mode: 'manual', reason: reason || '手动绑定', capabilities: detectCapabilities({ id: modelId }), updatedAt: Date.now() };
    saveSettings();
    renderTaskEditor(taskId);
    renderModelOverview();
}

// 单条模型的「能力」小标签：仅当服务端/名字明确暗示是 embedding 模型时打标；对话任务标红（不适合），向量任务标正常
function modelPickerTag(m, taskId) {
    const isEmbed = !!(m.capabilities && m.capabilities.embedding === 'confirmed');
    if (!isEmbed) return '';
    if (taskId === 'embedding') return '<span class="st-sd__model-item-tag">向量</span>';
    return '<span class="st-sd__model-item-tag st-sd__model-item-tag--warn">向量</span>';
}

function modelPickerItems(taskId, providerId, query) {
    const r = modelRoot();
    const cached = (providerId && r.modelCache && r.modelCache[providerId] && Array.isArray(r.modelCache[providerId].list)) ? r.modelCache[providerId].list : [];
    const q = String(query || '').trim().toLowerCase();
    return cached.filter(m => !q || String(m.id || '').toLowerCase().indexOf(q) >= 0);
}

// 按当前搜索关键词重渲染模型列表
function renderModelPickerList() {
    const overlay = $('#st-serendipity .st-sd__model-overlay');
    const listEl = overlay.find('.st-sd__model-list');
    const data = overlay.data('picker');
    if (!data) return;
    const q = String(overlay.find('.st-sd__model-search').val() || '');
    const items = modelPickerItems(data.taskId, data.providerId, q);
    if (!items.length) { listEl.html('<div class="st-sd__model-empty">没有匹配的模型（换个关键词，或点「拉取模型列表」重新拉）</div>'); return; }
    listEl.html(items.map(m => '<button type="button" class="st-sd__model-item" data-model="' + escapeHtml(m.id) + '"><span class="st-sd__model-item-id">' + escapeHtml(m.id) + '</span>' + modelPickerTag(m, data.taskId) + '</button>').join(''));
}

function openModelPicker(taskId, providerId) {
    const overlay = $('#st-serendipity .st-sd__model-overlay');
    if (!overlay.length) return;
    const r = modelRoot();
    const p = findProvider(providerId);
    const cached = (providerId && r.modelCache && r.modelCache[providerId] && Array.isArray(r.modelCache[providerId].list)) ? r.modelCache[providerId].list : [];
    overlay.data('picker', { taskId, providerId });
    overlay.find('.st-sd__model-modal-sub').text('（' + (TASK_LABELS[taskId] || taskId) + ' · ' + (p ? (p.name || p.id) : providerId) + ' · ' + cached.length + ' 个）');
    overlay.find('.st-sd__model-search').val('');
    renderModelPickerList();
    overlay.show();
    overlay.find('.st-sd__model-search').trigger('focus');
}
function closeModelPicker() {
    const overlay = $('#st-serendipity .st-sd__model-overlay');
    if (overlay.length) { overlay.hide(); overlay.removeData('picker'); }
}

function renderModelBudget() {
    const el = $('#st-serendipity .st-sd__mview[data-mview-pane="budget"]');
    if (!el.length) return;
    const b = settings.tokenBudget || {};
    const f = (k, def) => (b[k] != null && b[k] !== '' ? b[k] : def);
    const cell = (name, k, def, sub, step, min, max) => '<label class="st-sd__tune-cell"><span class="st-sd__tune-name">' + name + '</span>'
        + '<input type="number" class="st-sd__mbudget" data-k="' + k + '" min="' + min + '"' + (max ? ' max="' + max + '"' : '') + ' step="' + step + '" value="' + f(k, def) + '"><span class="st-sd__tune-sub">' + sub + '</span></label>';
    el.html(sdSec('01', 'Token 预算', '0 = 自动')
        + '<div class="st-sd__tune">'
        + cell('输入预算', 'inputTokenBudget', 0, '发给模型的上限', '1000', '0')
        + cell('输出预算', 'outputTokenBudget', 0, '留给模型输出的', '1000', '0')
        + cell('预留上下文', 'reservedContextTokens', 0, '不动的安全余量', '1000', '0')
        + cell('触发比例', 'summaryTriggerRatio', 0.8, '占输入预算达此比例才总结', '0.05', '0', '1')
        + cell('单块上限', 'maxChunkTokens', 0, '分段时每块最多多少 token', '500', '0')
        + cell('重叠', 'overlapTokens', 0, '新块开头带上上一块末尾', '100', '0')
        + cell('摘要目标', 'summaryTargetTokens', 0, '目标输出长度', '100', '0')
        + '</div>'
        + '<div class="st-sd__hint">这些预算目前是「估算」口径（未接真实 tokenizer，中文 1 字 ≈ 1 token、英文 4 字符 ≈ 1 token，往高估）。0 表示交给系统按任务模型上下文自动补全。</div>');
}
function renderModelLogs() {
    const el = $('#st-serendipity .st-sd__mview[data-mview-pane="logs"]');
    if (!el.length) return;
    const row = (tx) => {
        if (!tx) return '';
        const err = tx.error ? ' · ' + escapeHtml(tx.error) : '';
        const st = String(tx.status || '');
        const cls = st === 'committed' ? 'ok' : st === 'failed_retryable' ? 'failed' : st === 'invalidated' ? 'void' : 'pending';
        return '<div class="st-sd__mrow st-sd__mrow--log is-' + cls + '"><div class="st-sd__mrow-main">'
            + '<span class="st-sd__mrow-name">' + escapeHtml(tx.batchId || '') + (tx.regressed ? ' ⚠ 游标回退' : '') + '</span>'
            + '<span class="st-sd__mrow-src">' + escapeHtml(tx.status || '') + ' · ' + escapeHtml(fmtTime(tx.at || Date.now())) + (tx.fromFloor != null ? ' · 第' + tx.fromFloor + '–' + tx.toFloor + '楼' : '') + (tx.count != null ? ' · ' + tx.count + ' 条' : '') + err + '</span></div></div>';
    };
    const sTxs = (Array.isArray(settings.summaryTransactions) ? settings.summaryTransactions.slice(-20).reverse() : []).map(row).join('');
    const cTxs = (Array.isArray(settings.compressionTransactions) ? settings.compressionTransactions.slice(-20).reverse() : []).map(row).join('');
    el.html(sdSec('01', '连接测试')
        + '<div class="st-sd__mform-btns">' + TASK_IDS.map(t => '<button type="button" class="st-sd__mbtn st-sd__mtest" data-task="' + t + '">测试' + TASK_LABELS[t] + '</button>').join('') + '</div>'
        + '<div class="st-sd__hint">点「测试」会用该任务当前生效的模型发一句「请回复 OK」验证连通性（向量任务走 /embeddings）。</div>'
        + sdSec('02', '总结事务日志', '最近 20 条')
        + '<div class="st-sd__mrows">' + (sTxs || '<div class="st-sd__hint">暂无总结事务。</div>') + '</div>'
        + sdSec('03', '压缩事务日志', '最近 20 条')
        + '<div class="st-sd__mrows">' + (cTxs || '<div class="st-sd__hint">暂无压缩事务。</div>') + '</div>');
}

// ---------------- 记忆功能 ----------------
const TIMELINE_ANCHOR_MAX = 12; // 回传给总结模型的最近时间线条数
const TIMELINE_JUMP_WARN = 3;   // 相邻时间线条目天数跳跃超过该值视为可疑

function buildSummaryPrompt(transcript, userName, charName, storyTime) {
    // 时间锚点：把上一次剧情时间传进去，让模型接力推进，避免每轮孤立猜测导致时间线乱掉
    const timeAnchor = storyTime
        ? '当前剧情时间基准（上一次剧情进行到）：' + storyTime + '。若本段对话没有明确推进时间，请沿用这个时间；若剧情明确推进了时间，请给出推进后的具体时间。对话中仅仅回忆、提及过去的事，不算时间推进。'
        : '请根据本段内容判断剧情发生的大致时间（年/月/日 周几 几时几分）；若内容没有明确的时间信息，写出最接近的大致时间即可，不要虚构精确到分钟的具体时间。';
    // 结构化时间轴锚点（第X天 + 年月日几时几分 + 地点）：让模型接力推进天数，而不是每轮孤立猜测
    const timeAxisAnchor = (settings.storyDay != null)
        ? '当前剧情时间轴：第' + settings.storyDay + '天' + (settings.storyTime ? ' · ' + settings.storyTime : '') + (settings.storyLocation ? ' · ' + settings.storyLocation : '') + '。若本段剧情没有明确推进天数，请沿用第' + settings.storyDay + '天；若明确过了若干天，请给出推进后的天数。不得虚构新的具体时间，不得跳到更晚的天数，也不得退回更早的天数；对话中只是回忆、提及过去某一天的事，当前天数不变。'
        : '请根据本段内容，从故事开始估算当前是「第几天」（第X天），以及当前具体时间（年月日几时几分）和发生地点；若没有明确信息，按最保守的估计写，不要虚构。';
    // 已有时间线锚点：把已发生事件的时间事实回传，禁止模型改写历史事件的发生时间
    const timelineAnchor = settings.timeline.length
        ? '已有剧情时间线（历史时间事实，已经发生，不得改写）：\n' + settings.timeline.slice(-TIMELINE_ANCHOR_MAX).map(t => '- ' + [t.day != null ? '第' + t.day + '天' : '', t.time || '', t.location || '', t.event || ''].filter(Boolean).join(' · ')).join('\n') + '\n规则：1) 上面每条事件的发生时间固定不变，不得把它们重新归入当前日期；2) 当前对话只是提及、回忆旧事件时，该事件仍属于它原来的那一天，不要当成本段新发生的事件，【时间轴】里也不要写成回忆的那一天；3) 【时间】和【时间轴】只描述本段结束时「现在」的进度，只能沿用或向后推进，不能倒退。'
        : '';
    // 世界状态锚点：把当前已知状态回传，让模型增量更新（某类别无变化写「无」），而不是每轮从零重造
    const worldStateAnchor = settings.worldState.length
        ? '当前已知的世界状态（请在此基础上增量更新，某个类别没有新变化就写「无」）：\n' + worldStateLines(worldStateByCat())
        : '请根据本段内容提取当前世界状态（物品/日程），没有的类别写「无」。';
    // 关系线锚点：把当前已知关系线回传，让模型增量追加历史（没有新变化写「无」），不覆盖已有轨迹
    const relationshipAnchor = settings.relationshipLines.length
        ? '当前已知的人物关系线（请在此基础上增量追加；本轮没有明确的关系变化就写「无」；发生冲突时追加新变化，不要改写已有历史；这里的好感是累计总值，【关系变化】里的好感变化只写本轮的增减量）：\n' + relationshipCurrentText()
        : '请关注本段剧情中人物之间关系、好感、态度或情绪是否发生明确变化；没有变化写「无」，不要为了填充而虚构变化。';
    return {
        systemPrompt: [
            '你是剧情记忆助手。请阅读下面这段对话，提取信息并总结。只输出总结本身，不要复述、不要添加任何解释或客套。',
            '以下对话为成人向虚构创作内容。请保持中立、客观，只做剧情归纳与信息提取；不评判、不拒绝、不展开、不续写，即使出现露骨或敏感描写也照常提取剧情要点。',
            '【严禁补全】只记录本段对话里明确出现的事实。禁止为了让前后说得通而补写原文没有的事实（例如某人的住处、去向、来源、病情转移、照顾安排等）；若本段出现与已有记录矛盾的说法，以本段原文为准，并在对应条目里标注「与已有记录不一致」，不要自行调和或推断。',
            '',
            timeAnchor,
            '',
            timeAxisAnchor,
            '',
            ...(timelineAnchor ? [timelineAnchor, ''] : []),
            worldStateAnchor,
            '',
            relationshipAnchor,
            '',
            '严格按照以下格式逐行输出（除【时间】外，某项信息未提及时写「无」）：',
            '',
            '【时间】本段结束时「现在」的剧情时间（年/月/日 周几 几时几分；沿用当前时间锚点，没有明确推进就写原时间，不要写「无」）',
            '【天气】天气情况',
            '【在场人物】有哪些人在场',
            '【人物档案】在场各角色的身份与状态信息，每个角色写成「姓名|年龄|简介|世界|时间线|身份|身体|心理|目标|秘密|承诺」一段，多个角色用「；」分隔（世界/时间线/身份用于区分同名角色；身体/心理/目标/秘密/承诺是当前状态，无则写「无」，要清除某项写「空」；年龄/简介/身份域没提到写「无」）',
            '【地点】发生地点/场景',
            '【关键事件】本段发生的关键事件',
            '【角色衣着】' + charName + '的衣着',
            '【用户衣着】' + userName + '的衣着',
            '【物品】出现或获得的物品，逐项注明「已使用/未使用」，用顿号分隔',
            '【纪念日】本段是否出现值得纪念的日子（纪念日/特殊日子/初次发生的重要事情），写出纪念日名称及为什么值得纪念；没有写「无」',
            '【约定/承诺】新产生的约定或承诺',
            '【已完成约定】已完成的约定或承诺',
            '【详细总结】本段对话的详细总结',
            '【重要度】本段剧情的重要度，只写一个字母：S=绝对不能忘（重大转折/死亡/背叛/确认关系/世界规则/重大秘密/主线真相/重要承诺），A=重要剧情（关键事件/重要关系变化/重要道具），B=普通日常；拿不准写 B',
            '【时间轴】本段结束时的剧情进度，严格写成「第X天|地点|本段重要事情」三段（X 是从故事开始算的天数，如「第27天|北境营地|与斥候队长会面」；地点或事情未知写「无」）',
            '【世界状态】当前累计的世界状态，严格写成「类别：内容；类别：内容」单行（类别取：物品/日程，内容用顿号分隔；某类别无内容或未变化写「无」，需要清空某类写「空」）',
            '【关系变化】本轮人物关系是否发生明确变化；没有写「无」，有则严格写成「A→B|变化|变化前|变化后|好感变化|当前态度|原因|事件|第X天」单行（A→B=谁对谁；变化如「好感上升/关系升温/产生信任」；好感变化如「+10」「-5」，写不出写「无」；当前态度写不出写「无」；原因与事件写具体剧情；第X天为该变化发生的剧情天数）',
            '【剧情线】当前各剧情线的进展，每条写成「线名|类型|状态|目标|当前进展」一段，多条用「；」分隔；没有明确剧情线写「无」（类型取：主线/支线/感情线/伏笔线；状态取：进行中/已结束/搁置；线名要稳定一致，同一条线每次沿用同一个名字）',
            '【关系阶段】' + (userName || '用户') + '与' + (charName || '角色') + '目前的关系，严格写成「阶段|称谓」。阶段只能取：未表白（还没有人明确表白；称谓写实际关系，如陌生人/朋友/暧昧）、已表白（有一方明确表白且对方接受；称谓如恋人）、表白被拒、已分手。只看双方是否有过明确的表白，不要根据好感度、亲密举动、暗示来判断；本段没有新的表白或分手就沿用「' + relationText() + '」，不要改动',
            '【别名】本段原文明确指明「某个外号/代称/线上昵称」就是「某个正式名字」时，写成「别名=正式名」，多条用「；」分隔；没有写「无」。只在原文明确说明时才写（如「沈导就是沈星辞」），不要猜测。',
            '【对话归属】本段叙述中带引号的台词，若原文能确定说话人，写成「台词前8字|说话人名」，多条用「；」分隔；无法确定的不要写；没有写「无」。线上消息「【名字：内容】」的说话人就是其名字，不必写在这里。',
            '【永记】本段出现的、以后无论过多久都绝不能忘的关键事实（重大转折、确认的关系、生死、重要承诺与约定、纪念日、身份秘密、世界规则），每条一句话并写明第几天，多条用「；」分隔；日常琐事不算，没有写「无」',
        ].join('\n').split('\n').filter(l => settings.storylineEnabled !== false || !l.startsWith('【剧情线】')).join('\n'),
        prompt: transcript,
    };
}

// 从总结结果里解析【时间】行，作为剧情时间锚点
function extractStoryTime(text) {
    const m = String(text).match(/【时间】\s*([^\n]+)/);
    if (m && m[1]) {
        const t = m[1].trim();
        if (t && t !== '无') return t;
    }
    return '';
}

// 「第X天」里的 X：支持阿拉伯数字 / 全角数字 / 中文数字（三、十二、二十三、一百零五）；解析不出返回 null
function parseDayNumber(str) {
    let t = String(str == null ? '' : str).trim().replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
    if (!t) return null;
    if (/^\d+$/.test(t)) { const n = parseInt(t, 10); return n <= 36500 ? n : null; }
    const D = { '零': 0, '〇': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
    if (!/^[零〇一二两三四五六七八九十百]+$/.test(t)) return null;
    let total = 0, cur = 0;
    for (const ch of t) {
        if (ch in D) cur = D[ch];
        else if (ch === '十') { total += (cur || 1) * 10; cur = 0; }
        else if (ch === '百') { total += (cur || 1) * 100; cur = 0; }
    }
    total += cur;
    return total <= 36500 ? total : null;
}

// 事件描述是不是「回忆/追述」而不是现在发生的场景
const RECOLLECTION_RE = /回忆|回想|想起|忆起|忆及|追忆|闪回|梦见|梦到|梦境/;

// 从总结结果里解析【时间轴】行 → { day, period, location, event, recollection, raw }（解析不出返回 null）
// 时间轴格式已改为「第X天|地点|重要事情」三段；旧版「第X天|时段|地点|重要事情」四段也兼容解析。
function extractTimeAxis(text) {
    const m = String(text).match(/【时间轴】\s*([^\n]+)/);
    if (!m || !m[1]) return null;
    const raw = m[1].trim();
    if (!raw || raw === '无') return null;
    const parts = raw.split(/[|｜]/).map(s => s.trim()).filter(Boolean);
    const dayM = parts[0] && (parts[0].match(/第\s*([0-9０-９零〇一二两三四五六七八九十百]+)\s*天/) || parts[0].match(/\bDay\s*(\d+)/i));
    const day = dayM ? parseDayNumber(dayM[1]) : null;
    let period = '';
    let location = '';
    let event = '';
    if (parts.length >= 4 && PERIODS.includes(parts[1])) {
        // 旧四段格式：第二段是已知时段则跳过
        period = parts[1];
        location = (parts[2] && parts[2] !== '无') ? parts[2] : '';
        event = (parts[3] && parts[3] !== '无') ? parts[3] : '';
    } else {
        location = (parts[1] && parts[1] !== '无') ? parts[1] : '';
        event = (parts[2] && parts[2] !== '无') ? parts[2] : '';
    }
    if (day == null && !location && !event) return null;
    return { day, period, location, event, recollection: RECOLLECTION_RE.test(event), raw };
}

// ---------------- 按日期算天数（一月一日 00:00 = 第一天，一月二日 00:00 = 第二天） ----------------
// 从【时间】文本里取公历式日期：「2026年1月1日」「星历1297年4月20日 星期日 18:05」「1月1日」；取不到返回 null
function parseCalendarDate(text) {
    const t = String(text || '').replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
    const CN_DIGIT = /^[〇零一二三四五六七八九\d]+$/;
    // 年：阿拉伯数字，或逐位中文数字（一九九七 / 一二九七）
    const yearOf = (x) => {
        if (/^\d+$/.test(x)) return parseInt(x, 10);
        if (CN_DIGIT.test(x)) return parseInt(x.replace(/[〇零]/g, '0').replace(/[一二三四五六七八九]/g, c => '一二三四五六七八九'.indexOf(c) + 1), 10);
        return null;
    };
    // 月 / 日：阿拉伯数字，或中文数字（一、十二、二十三）
    const numOf = (x) => (/^\d+$/.test(x) ? parseInt(x, 10) : parseDayNumber(x));
    const SEP = '\\s*[年/\\-.]\\s*';
    const full = new RegExp('([〇零一二三四五六七八九\\d]{1,5})' + SEP + '([〇零一二三四五六七八九十\\d]{1,3})\\s*(?:月|[/\\-.])\\s*([〇零一二三四五六七八九十\\d]{1,3})\\s*[日号]?');
    let m = t.match(full);
    if (m && /年|[/\-.]/.test(t.slice(m.index, m.index + m[0].length + 1))) {
        const y = yearOf(m[1]), mo = numOf(m[2]), d = numOf(m[3]);
        if (y != null && mo != null && d != null) return { y, m: mo, d };
    }
    const md = t.match(/([〇零一二三四五六七八九十\d]{1,3})\s*月\s*([〇零一二三四五六七八九十\d]{1,3})\s*[日号]/);
    if (md) {
        const mo = numOf(md[1]), d = numOf(md[2]);
        if (mo != null && d != null) return { y: null, m: mo, d };
    }
    return null;
}
// 日期 → 日序号（自 1970-01-01 起的天数）；非法日期（如 2 月 30 日）返回 null。没写年份时取离上次日期最近的那一年。
function calendarDayNumber(c, nearAbs) {
    if (!c || c.m < 1 || c.m > 12 || c.d < 1 || c.d > 31) return null;
    const valid = (y) => { const dt = new Date(Date.UTC(y, c.m - 1, c.d)); return dt.getUTCMonth() === c.m - 1 && dt.getUTCDate() === c.d; };
    if (c.y != null) return valid(c.y) ? Math.round(Date.UTC(c.y, c.m - 1, c.d) / 86400000) : null;
    const base = nearAbs != null ? new Date(nearAbs * 86400000).getUTCFullYear() : new Date().getUTCFullYear();
    let best = null;
    for (const y of [base - 1, base, base + 1]) {
        if (!valid(y)) continue;
        const a = Math.round(Date.UTC(y, c.m - 1, c.d) / 86400000);
        if (nearAbs == null) return a;
        if (best == null || Math.abs(a - nearAbs) < Math.abs(best - nearAbs)) best = a;
    }
    return best;
}
// 用【时间】的日期校正本轮的天数：第一次见到日期时定锚点（该日 = 模型写的天数，没写则为第1天）；之后天数 = 日期 - 锚点 + 1。
// 只改天数，不改时间文字；与模型写的天数不一致时以日期为准，并记入时间修复日志。
function alignDayToDate(axis, timeText) {
    if (!axis || !settings) return axis;
    const c = parseCalendarDate(timeText);
    if (!c) return axis;
    const anc = settings.dayAnchor;
    const abs = calendarDayNumber(c, anc && anc.last != null ? anc.last : null);
    if (abs == null) return axis;
    if (!anc || anc.abs == null) {
        const d0 = axis.day != null ? axis.day : 1;
        settings.dayAnchor = { abs: abs - (d0 - 1), last: abs };
        return axis;
    }
    anc.last = abs;
    const day = abs - anc.abs + 1;
    if (day < 1) return axis; // 早于锚点的日期不改动，交给原有的倒退保护
    if (axis.day !== day) {
        logTimeFix('按日期校正天数：「' + String(timeText).trim() + '」属于第' + day + '天（总结写的是' + (axis.day != null ? '第' + axis.day + '天' : '无天数') + '）');
        axis.day = day;
    }
    return axis;
}

// 按日期重算已有时间轴的天数。锚点没有时，用「有日期且天数最小」的那条反推（它的天数 = 那条的天数）。
// 只改有可解析日期的条目；返回 { changed, total, anchored, reason }
function recalcTimelineDays() {
    const list = Array.isArray(settings.timeline) ? settings.timeline : [];
    let anc = settings.dayAnchor;
    if (!anc || anc.abs == null) {
        const cands = list.filter(e => e && e.day != null && parseCalendarDate(e.time))
            .map(e => ({ e, abs: calendarDayNumber(parseCalendarDate(e.time), null) }))
            .filter(x => x.abs != null)
            .sort((a, b) => a.e.day - b.e.day);
        if (!cands.length) return { changed: 0, total: list.length, anchored: false, reason: '没有带日期的时间轴条目，无法定锚点' };
        anc = { abs: cands[0].abs - (cands[0].e.day - 1), last: cands[0].abs };
        settings.dayAnchor = anc;
    }
    let changed = 0, total = 0;
    for (const e of list) {
        if (!e || !e.time) continue;
        const c = parseCalendarDate(e.time);
        if (!c) continue;
        const abs = calendarDayNumber(c, anc.abs);
        if (abs == null) continue;
        total++;
        const day = abs - anc.abs + 1;
        if (day >= 1 && e.day !== day) { e.day = day; changed++; }
    }
    if (changed) logTimeFix('按日期重算已有时间轴天数：校正 ' + changed + ' 条');
    return { changed, total, anchored: true, reason: '' };
}

// 判断新进度天数相对当前天数的走向：backward=倒退 / jump=一次跳过太多天 / ok
function checkTimeAdvance(day) {
    const prev = settings.storyDay;
    if (day == null || prev == null) return { kind: 'ok', prev };
    if (day < prev) return { kind: 'backward', prev };
    if (day - prev > TIMELINE_JUMP_WARN) return { kind: 'jump', prev };
    return { kind: 'ok', prev };
}

// 从时间字符串里提取「几时几分」（支持 19:05 / 19：05 / 19时05分 / 19点05），换算成当天分钟数；解析不出返回 null
function extractClock(str) {
    const s = String(str || '');
    let m = s.match(/(\d{1,2})\s*[:：]\s*(\d{1,2})/);
    if (!m) m = s.match(/(\d{1,2})\s*[时点]\s*(\d{1,2})\s*分?/);
    if (!m) return null;
    const h = parseInt(m[1], 10), mm = parseInt(m[2], 10);
    if (h > 23 || mm > 59) return null;
    return h * 60 + mm;
}

// 某天当前已知的最晚时刻（分钟数，取当前锚点与时间轴同日条目的最大值）；解析不出返回 null
function latestClockOnDay(day) {
    let max = null;
    if (settings.storyDay === day) max = extractClock(settings.storyTime);
    for (const e of settings.timeline) {
        if (e.day !== day) continue;
        const c = extractClock(e.time);
        if (c != null && (max == null || c > max)) max = c;
    }
    return max;
}

// 采用待确认的大跨度跳跃：时间轴推进到该天，补记当时的时间线条目，并把挂起期间写下的记忆改标到新日期
function applyPendingJump() {
    const p = settings.pendingJump;
    if (!p) return;
    settings.pendingJump = null;
    settings.storyDay = p.day;
    if (p.period) settings.storyPeriod = p.period;
    if (p.location) settings.storyLocation = p.location;
    if (p.storyTime) settings.storyTime = p.storyTime;
    if (!p.recollection) pushTimelineEntry(p.day, settings.storyTime, p.location, p.event, p.period);
    for (const m of settings.permanentMemories) {
        if (!p.memIds.includes(m.id)) continue;
        m.storyDay = p.day; m.day = p.day;
        if (p.period) { m.storyPeriod = p.period; m.period = p.period; }
        if (p.location) { m.storyLocation = p.location; m.location = p.location; }
        if (p.storyTime) m.storyTime = p.storyTime;
    }
}

// 时间线列表：叠加新场景（第X天/年月日几时几分/地点/重要事情）
// 去重：同一天里描述相同的事件只记一次（不只比对最后一条，避免重新总结/回滚重做后出现重复）；返回新增的条目，重复返回 null
function pushTimelineEntry(day, time, location, event, period, src, srcIdx, srcSig) {
    if (day == null && !time && !location && !event) return null;
    const norm = t => String(t || '').replace(/\s+/g, '');
    const ev = norm(event);
    const dup = settings.timeline.some(e => e.day === day && (ev
        ? norm(e.event) === ev
        : (e.time === time && e.location === location && !e.event)));
    if (dup) return null;
    const entry = { id: uid(), day, time, location, event, period: period || '', origDay: null };
    if (src) entry.src = src;
    if (srcIdx != null) entry.srcIdx = srcIdx;
    if (srcSig) entry.srcSig = srcSig; // 来源消息内容签名：原地编辑正文（不改 swipe_id）也能被对账检出
    settings.timeline.push(entry);
    return entry;
}

// 编辑时间轴「最新（天数最大且不落后于当前锚点）」的条目后，把标题锚点同步过去，避免改了时间轴、标题还停在旧时间
function syncAnchorFromTimeline(e) {
    if (!e || e.day == null) return;
    const maxDay = settings.timeline.reduce((mx, t) => (t.day != null && (mx == null || t.day > mx)) ? t.day : mx, null);
    if (maxDay != null && e.day < maxDay) return;                  // 不是最新那条，不动锚点
    if (settings.storyDay != null && e.day < settings.storyDay) return; // 想回退到更早的天数请用标题「编辑」
    settings.storyDay = e.day;
    if (e.time) settings.storyTime = e.time;
    if (e.location) settings.storyLocation = e.location;
    if (e.period) settings.storyPeriod = e.period;
}

// 把世界状态按类别分组（供注入与展示复用）
function worldStateByCat() {
    const map = {};
    for (const cat of WORLD_CATS) map[cat] = [];
    for (const e of settings.worldState) {
        if (e.needsReview) continue; // 待核对（来源被重roll/删除）的世界状态不再注入，避免陈旧事实影响生成
        if (map[e.cat]) map[e.cat].push(e.text);
    }
    return map;
}
function worldStateLines(byCat) {
    return WORLD_CATS.map(cat => cat + '：' + (byCat[cat] && byCat[cat].length ? byCat[cat].join('、') : '无')).join('\n');
}

// 把当前关系线渲染成紧凑文本（供总结锚点与正文注入复用）
function relationshipCurrentText() {
    return settings.relationshipLines.filter(l => !l.needsReview).map(l =>
        resolveEntityRef(l.a).display + '→' + resolveEntityRef(l.b).display + '：关系 ' + lineRelationText(l)
        + (l.current.affection ? '，好感 ' + l.current.affection : '')
        + (l.current.attitude ? '，态度 ' + l.current.attitude : '')
    ).join('\n');
}

// 角色实体字段分两类：稳定字段（年龄/简介/身份域，只补空、不覆盖）；状态字段（身体/心理/目标/秘密/承诺，快照式：非空替换、「空」清空、「无」保留）
const ENTITY_STABLE_FIELDS = ['age', 'note', 'world', 'timeline', 'identity'];
const ENTITY_STATE_FIELDS = ['body', 'mind', 'goal', 'secret', 'promise'];

// 角色实体渲染成紧凑文本（供正文注入复用；身份域非空时拼成「世界·时间线·身份」标签）
function entityDomain(n) {
    return [n.world, n.timeline, n.identity].filter(Boolean).join('·');
}
// 关系线引用解析：'你' → 用户；'@<entityId>' → 实体；裸字符串 → 未登记名字（尽量按名匹配唯一实体以带上身份域）
function resolveEntityRef(ref) {
    const r = typeof ref === 'string' ? ref : '';
    if (r.startsWith('@')) {
        const id = r.slice(1);
        const e = settings.entities.find(x => x.id === id);
        if (e) {
            const domain = entityDomain(e);
            return { name: e.name, display: e.name + (domain ? '（' + domain + '）' : ''), entityId: id };
        }
        return { name: r, display: r, entityId: '' };
    }
    const matches = settings.entities.filter(e => e.name === r);
    if (matches.length === 1) {
        const domain = entityDomain(matches[0]);
        return { name: r, display: r + (domain ? '（' + domain + '）' : ''), entityId: matches[0].id };
    }
    return { name: r, display: r, entityId: '' };
}
// 名字 → 关系线引用（总结解析/手动建立时用）：'你' 保留；唯一同名 → 该实体；多个同名 → 取最新（第 3 步再做智能识别）；无实体 → 保留裸名
function nameToRef(name) {
    const n = String(name || '').trim();
    if (!n || n === '你') return '你';
    const ms = settings.entities.filter(e => e.name === n);
    if (ms.length === 1) return '@' + ms[0].id;
    if (ms.length > 1) return '@' + ms[ms.length - 1].id;
    return n;
}
// 记忆按角色挂靠：文本里出现且只出现一个实体的名字 → 关联该实体；多个名字/同名多个 → 留空（避免误挂）
function inferMemoryEntity(text) {
    const t = String(text || '');
    const hits = settings.entities.filter(e => e.name && t.includes(e.name));
    return hits.length === 1 ? hits[0].id : '';
}
function npcText() {
    return settings.entities.filter(n => !n.needsReview).map(n => n.name
        + (entityDomain(n) ? '（' + entityDomain(n) + '）' : '')
        + (n.age ? '，' + n.age + '岁' : '')
        + (n.note ? '，' + n.note : '')
        + (n.goal ? '；目标：' + n.goal : '')
        + (n.secret ? '；秘密：' + n.secret : '')
        + (n.promise ? '；承诺：' + n.promise : '')).join('\n');
}
// 从总结结果里解析【世界状态】行 → { entries: [{ cat, text }], clearCats: [cat] }
// 约定：某类别写「无」= 保留原样；写「空」= 清空该类
function extractWorldState(text) {
    const m = String(text).match(/【世界状态】\s*([^\n]+)/);
    if (!m || !m[1]) return { entries: [], clearCats: [] };
    const raw = m[1].trim();
    if (!raw || raw === '无') return { entries: [], clearCats: [] };
    const entries = [];
    const clearCats = [];
    const segs = raw.split(/[；;]/).map(s => s.trim()).filter(Boolean);
    for (const seg of segs) {
        const ci = seg.indexOf('：');
        const ci2 = seg.indexOf(':');
        const idx = ci >= 0 ? ci : ci2;
        if (idx <= 0) continue;
        const cat = seg.slice(0, idx).trim();
        const content = seg.slice(idx + 1).trim();
        if (!content || content === '无') continue;
        if (content === '空') { clearCats.push(cat); continue; }
        for (const item of content.split(/[、，,]/).map(s => s.trim()).filter(Boolean)) {
            entries.push({ cat, text: item });
        }
    }
    return { entries, clearCats };
}
// 快照式合并：某类别本次有输出就替换整类；「空」则清空该类；无输出保留原样
function applyWorldState(parsed, src, srcIdx, srcSig) {
    const entries = parsed.entries || [];
    const clearCats = parsed.clearCats || [];
    for (const cat of clearCats) {
        settings.worldState = settings.worldState.filter(e => e.cat !== cat);
    }
    for (const cat of WORLD_CATS) {
        const items = entries.filter(e => e.cat === cat);
        if (!items.length) continue;
        settings.worldState = settings.worldState.filter(e => e.cat !== cat);
        for (const it of items) settings.worldState.push(stampSrc({ id: uid(), cat, text: it.text }, src, srcIdx, srcSig));
    }
}

// ---------------- 情感线 / 关系轨迹 ----------------
// 从总结结果里解析【关系变化】行 → { a, b, change, from, to, affection, attitude, reason, event, day }（无变化/解析失败返回 null）
// 格式：A→B|变化|变化前|变化后|好感变化|当前态度|原因|事件|第X天
function extractRelationshipChange(text) {
    const m = String(text).match(/【关系变化】\s*([^\n]+)/);
    if (!m || !m[1]) return null;
    const raw = m[1].trim();
    if (!raw || raw === '无') return null;
    const p = raw.split(/[|｜]/).map(s => s.trim());
    const pair = (p[0] || '').split(/→|->|➜|⟶/).map(s => s.trim()).filter(Boolean);
    if (pair.length < 2) return null;
    const dayM = (p[8] || '').match(/第\s*(\d+)\s*天/);
    const clean = (idx) => {
        const v = p[idx];
        return (v && v !== '无' && v !== '未知') ? v : '';
    };
    return {
        a: pair[0],
        b: pair[1],
        change: clean(1),
        from: clean(2),
        to: clean(3),
        affection: clean(4),
        attitude: clean(5),
        reason: clean(6),
        event: clean(7),
        day: dayM ? parseInt(dayM[1], 10) : null,
    };
}

// 找到（或新建）一条 A→B 的关系线（方向敏感：A 对 B）
function findRelationshipLine(a, b) {
    let line = settings.relationshipLines.find(l => l.a === a && l.b === b);
    if (!line) {
        line = { id: uid(), a, b, current: { affection: '', relationship: '', attitude: '' }, history: [] };
        settings.relationshipLines.push(line);
    }
    return line;
}

// 追加关系变化：历史只追加不改写；current 更新为最新状态
function applyRelationshipChange(ch, src, srcIdx, srcSig) {
    if (!ch || !ch.a || !ch.b) return;
    const line = findRelationshipLine(nameToRef(ch.a), nameToRef(ch.b));
    if (ch.to && !isUserCharLine(line)) line.current.relationship = ch.to; // 用户与角色的关系以时间卡为准，不让总结的旧文字覆盖
    // 好感：总结给的是本轮增减量（如 +10 / -5），累加成总好感；写不成数字的文字描述则直接作为当前好感
    if (ch.affection) {
        const dm = String(ch.affection).replace(/[＋]/g, '+').replace(/[－−–]/g, '-').match(/^\s*([+-]?\d+)\s*(?:点|分)?\s*$/);
        if (dm) {
            if (line.current.score == null) {
                const base = parseInt(String(line.current.affection).replace(/[＋]/g, '+').replace(/[－−–]/g, '-'), 10);
                line.current.score = isNaN(base) ? 0 : base;
            }
            line.current.score = Math.max(-100, Math.min(100, line.current.score + parseInt(dm[1], 10)));
            line.current.affection = (line.current.score > 0 ? '+' : '') + line.current.score;
        } else {
            line.current.affection = ch.affection;
            line.current.score = null;
        }
    }
    if (ch.attitude) line.current.attitude = ch.attitude;
    const entry = {
        id: uid(),
        day: (ch.day != null) ? ch.day : settings.storyDay,
        from: ch.from,
        to: ch.to,
        change: ch.change,
        reason: ch.reason,
        event: ch.event,
        affection: ch.affection || '',
    };
    if (src) { entry.src = src; entry.srcIdx = (srcIdx != null) ? srcIdx : null; entry.srcSig = srcSig || ''; }
    line.history.push(entry);
}

// ---------------- 剧情线 / 多线关联 ----------------
// 从总结结果里解析【剧情线】行 → [{ title, kind, status, goal, summary }]（无写「无」返回空数组）
// 格式：线名|类型|状态|目标|当前进展，多条用「；」分隔
const STORYLINE_KINDS = ['主线', '支线', '感情线', '伏笔线'];
const STORYLINE_STATUS = ['进行中', '已结束', '搁置'];
function normalizeStorylineKind(v) {
    const s = String(v || '').trim();
    return STORYLINE_KINDS.includes(s) ? s : '支线';
}
function normalizeStorylineStatus(v) {
    const s = String(v || '').trim();
    return STORYLINE_STATUS.includes(s) ? s : '进行中';
}
function extractStorylines(text) {
    const m = String(text).match(/【剧情线】\s*([^\n]+)/);
    if (!m || !m[1]) return [];
    const raw = m[1].trim();
    if (!raw || raw === '无') return [];
    return raw.split(/[；;]/).map(seg => seg.trim()).filter(Boolean).map(seg => {
        const p = seg.split(/[|｜]/).map(s => s.trim());
        const title = (p[0] || '').trim();
        if (!title) return null;
        return {
            title,
            kind: normalizeStorylineKind(p[1]),
            status: normalizeStorylineStatus(p[2]),
            goal: (p[3] && p[3] !== '无') ? p[3] : '',
            summary: (p[4] && p[4] !== '无') ? p[4] : '',
        };
    }).filter(Boolean);
}

// 应用剧情线：按线名（忽略首尾空白与大小写）合并——新线追加、已有线更新状态/目标/当前进展/最后活跃日（startDay 只在新线时记录，历史不删不改）
// 标题归一：去空白/标点/括号，去掉末尾「线/主线/支线」，用于判断是不是同一条剧情线
function normTitle(s) {
    return String(s || '').toLowerCase()
        .replace(/[\s·・—\-_:：|｜「」『』【】《》“”"'‘’()（）,，.。!！?？~～]/g, '')
        .replace(/(支线|主线|线)$/, '');
}
// 同一件事的不同写法：归一后相等，或较短的那个（至少 4 个字）包含在较长的里面
function sameTitle(a, b) {
    const x = normTitle(a), y = normTitle(b);
    if (!x || !y) return false;
    if (x === y) return true;
    const short = x.length <= y.length ? x : y, long = x.length <= y.length ? y : x;
    return short.length >= 4 && long.includes(short);
}
// 一键校准：合并同一件事的剧情线、同名人物（并把引用改到保留的那条上）、完全相同的伏笔。
// 合并不可撤销，所以调用前要确认。返回各类合并的条数。
function calibrateData() {
    const out = { storylines: 0, entities: 0, relations: 0, foreshadows: 0 };
    const minD = (a, b) => (a == null ? b : (b == null ? a : Math.min(a, b)));
    const maxD = (a, b) => (a == null ? b : (b == null ? a : Math.max(a, b)));
    // 剧情线：同一件事（标题归一后相同或互相包含）合并到最早的那条
    const keptSl = [];
    for (const sl of (settings.storylines || [])) {
        const k = keptSl.find(x => x.title && sl.title && sameTitle(x.title, sl.title));
        if (!k) { keptSl.push(sl); continue; }
        out.storylines++;
        k.startDay = minD(k.startDay, sl.startDay);
        k.lastDay = maxD(k.lastDay, sl.lastDay);
        if (!k.summary) k.summary = sl.summary || '';
        if (!k.goal) k.goal = sl.goal || '';
        if (sl.status === '进行中') k.status = '进行中';
    }
    settings.storylines = keptSl;
    // 人物：先把别名统一成正式名，再同名合并到最早的那条，空字段补上，引用（记忆 entityRef、关系线 @id）改指向保留的那条
    for (const e of (settings.entities || [])) { const c = canonicalName(e.name); if (c && c !== e.name) e.name = c; }
    const keptEnt = [];
    const remap = {};
    for (const e of (settings.entities || [])) {
        const name = String(e.name || '').trim();
        const k = keptEnt.find(x => String(x.name || '').trim() === name);
        if (!k) { keptEnt.push(e); continue; }
        remap[e.id] = k.id;
        out.entities++;
        for (const f of Object.keys(e)) {
            if (f === 'id' || f === 'name') continue;
            if (typeof e[f] === 'string' && e[f] && !k[f]) k[f] = e[f];
        }
    }
    settings.entities = keptEnt;
    if (Object.keys(remap).length) {
        for (const list of [settings.memories, settings.longMemories, settings.permanentMemories]) {
            for (const m of (Array.isArray(list) ? list : [])) if (m && remap[m.entityRef]) m.entityRef = remap[m.entityRef];
        }
        const keptRel = [];
        for (const l of (settings.relationshipLines || [])) {
            if (l.a && l.a.startsWith('@') && remap[l.a.slice(1)] !== undefined) l.a = '@' + remap[l.a.slice(1)];
            if (l.b && l.b.startsWith('@') && remap[l.b.slice(1)] !== undefined) l.b = '@' + remap[l.b.slice(1)];
            const dup = keptRel.find(x => x.a === l.a && x.b === l.b);
            if (!dup) { keptRel.push(l); continue; }
            out.relations++;
            dup.history = (dup.history || []).concat(l.history || []);
            const lc = l.current || {};
            if (!dup.current.relationship) dup.current.relationship = lc.relationship || '';
            if (!dup.current.affection) dup.current.affection = lc.affection || '';
            if (!dup.current.attitude) dup.current.attitude = lc.attitude || '';
        }
        settings.relationshipLines = keptRel;
    }
    // 伏笔：标题归一后完全相同才合并（不做包含判断，避免误删不同的伏笔）
    const keptF = [];
    for (const f of (settings.foreshadows || [])) {
        if (keptF.some(x => normTitle(x.title) === normTitle(f.title))) { out.foreshadows++; continue; }
        keptF.push(f);
    }
    settings.foreshadows = keptF;
    return out;
}

// 两个世界名是否冲突：双方都有值，且归一后既不相等也不互相包含（「现代」与「现代都市」算同一个世界）
function worldConflict(a, b) {
    const x = normTitle(a), y = normTitle(b);
    if (!x || !y) return false;
    return !(x === y || x.includes(y) || y.includes(x));
}
function applyStorylines(list, src, srcIdx, srcSig) {
    if (!Array.isArray(list) || !list.length) return;
    for (const sl of list) {
        const existing = settings.storylines.find(x => x.title && sameTitle(x.title, sl.title));
        if (existing) {
            const changed = existing.kind !== sl.kind || existing.status !== sl.status
                || (sl.goal && sl.goal !== existing.goal)
                || (sl.summary && sl.summary !== existing.summary);
            existing.kind = sl.kind;
            existing.status = sl.status;
            if (sl.goal) existing.goal = sl.goal;
            existing.summary = sl.summary;
            existing.lastDay = settings.storyDay != null ? settings.storyDay : existing.lastDay;
            if (changed) stampSrc(existing, src, srcIdx, srcSig);
        } else {
            settings.storylines.push(stampSrc({
                id: uid(),
                title: sl.title.trim(),
                kind: sl.kind,
                status: sl.status,
                summary: sl.summary,
                goal: sl.goal,
                startDay: settings.storyDay != null ? settings.storyDay : null,
                lastDay: settings.storyDay != null ? settings.storyDay : null,
            }, src, srcIdx, srcSig));
        }
    }
}

// ---------------- 角色实体自动登记 ----------------
// 从总结结果里解析【在场人物】行 → 名字数组（过滤代词/无意义指称）
const ENTITY_PRONOUNS = new Set(['你', '我', '他', '她', '它', '你们', '我们', '他们', '她们', '大家', '众人', '自己', '某人', '路人', '群众', '主角', '那个人', '那个男人', '那个女人', '这位', '那位']);
function extractPresentChars(text) {
    const m = String(text).match(/【在场人物】\s*([^\n]+)/);
    if (!m || !m[1]) return [];
    const raw = m[1].trim();
    if (!raw || raw === '无') return [];
    return raw.split(/[、，,；;\s]+/)
        .map(s => s.replace(/^[「『"']+|[」』"']+$/g, '').trim())
        .filter(Boolean)
        .filter(name => !ENTITY_PRONOUNS.has(name));
}
// 把本次总结的来源身份键/下标/内容签名打到结构化状态条目上（来源失效时据此标「待核对」，不删条目）
function stampSrc(e, src, srcIdx, srcSig) {
    if (!e || !src) return e;
    e.src = src;
    e.srcIdx = (srcIdx != null) ? srcIdx : null;
    e.srcSig = srcSig || '';
    e.needsReview = false;
    return e;
}
// 把名字登记为角色实体（身份域留空；同名已存在则不重复，不自动拆分同名）
function registerEntities(names, src, srcIdx, srcSig) {
    if (!Array.isArray(names)) return;
    for (const name of names) {
        if (!name) continue;
        if (settings.entities.some(e => e.name === name)) continue;
        settings.entities.push(stampSrc({ id: uid(), name, age: '', note: '', world: '', timeline: '', identity: '', body: '', mind: '', goal: '', secret: '', promise: '' }, src, srcIdx, srcSig));
    }
}
// 从总结结果里解析【重要度】行 → 'S' | 'A' | 'B'（解析失败/非 S/A 默认 'B'）
function extractImportance(text) {
    const m = String(text).match(/【重要度】\s*([^\n]+)/);
    if (!m || !m[1]) return 'B';
    const v = m[1].trim().toUpperCase().replace(/[^SAB]/g, '');
    return (v === 'S' || v === 'A') ? v : 'B';
}
// 从总结结果里解析【地点】行
function extractLocation(text) {
    const m = String(text).match(/【地点】\s*([^\n]+)/);
    return (m && m[1] && m[1].trim() !== '无') ? m[1].trim() : '';
}
// 从总结结果里解析衣着：角色衣着 + 用户衣着合并成一行
function extractClothing(text) {
    const s = String(text);
    const c = s.match(/【角色衣着】\s*([^\n]+)/);
    const u = s.match(/【用户衣着】\s*([^\n]+)/);
    const parts = [];
    if (c && c[1] && c[1].trim() !== '无') parts.push('角色：' + c[1].trim());
    if (u && u[1] && u[1].trim() !== '无') parts.push('用户：' + u[1].trim());
    return parts.join('；');
}
// 从总结结果里解析【物品】行 → [{ name, used }]（逐项标注是否使用）
function extractItems(text) {
    const m = String(text).match(/【物品】\s*([^\n]+)/);
    if (!m || !m[1]) return [];
    const raw = m[1].trim();
    if (!raw || raw === '无') return [];
    const out = [];
    for (const seg of raw.split(/[、，,；;]/)) {
        const s = seg.trim();
        if (!s) continue;
        let name = s, used = false;
        const um = s.match(/[（(]?\s*(已使用|未使用|使用中|未用)\s*[）)]?$/);
        if (um) {
            name = s.slice(0, um.index).replace(/[（(]\s*$/, '').trim();
            used = um[1] === '已使用' || um[1] === '使用中';
        }
        if (name) out.push({ name, used });
    }
    return out;
}
// 从总结结果里解析【纪念日】行 → { name, reason } | null
// 周几：从时间文本里取（「周二」「星期三」）
function weekdayOf(text) {
    const m = String(text || '').match(/(?:周|星期)([一二三四五六日天])/);
    return m ? '周' + (m[1] === '天' ? '日' : m[1]) : '';
}
// 【天气】解析：「无」/空 = 未提及
function extractWeather(text) {
    const m = String(text || '').match(/【天气】\s*([^\n]+)/);
    const v = m && m[1] ? m[1].trim().replace(/[。.]$/, '') : '';
    return (!v || v === '无' || v === '未提及') ? '' : v.slice(0, 12);
}
// 角色与用户的关系阶段：只看有没有明确表白
const RELATION_STAGES = ['未表白', '已表白', '表白被拒', '已分手'];
function extractRelationStage(text) {
    const m = String(text || '').match(/【关系阶段】\s*([^\n]+)/);
    if (!m || !m[1]) return null;
    const raw = m[1].trim();
    if (!raw || raw === '无') return null;
    const parts = raw.split(/[|｜]/).map(x => x.trim());
    const stage = RELATION_STAGES.find(x => parts[0] === x || parts[0].startsWith(x));
    if (!stage) return null;
    return { stage, label: (parts[1] && parts[1] !== '无' ? parts[1] : '').slice(0, 10) };
}
// 合并：用户手动改过的，模型不覆盖；已表白后不会被「未表白」倒退回去（只有「已分手」能改变）
function applyRelationStage(next) {
    const cur = settings.userRelation || (settings.userRelation = { stage: '未表白', label: '', day: null, manual: false });
    if (!next || cur.manual) return false;
    if (cur.stage === '已表白' && next.stage === '未表白') return false;
    if (cur.stage === next.stage && (!next.label || cur.label === next.label)) return false;
    settings.userRelation = { stage: next.stage, label: next.label || cur.label || '', day: settings.storyDay, manual: false };
    return true;
}
function relationText() {
    const r = settings.userRelation;
    if (!r || !r.stage) return '';
    return r.stage + (r.label ? '（' + r.label + '）' : '');
}
// 「你」与当前角色之间的关系线：关系文字只认时间卡的「角色与用户关系」，人物面板与时间卡始终一致
function isUserCharLine(l) {
    if (!l || !activeChar) return false;
    const other = l.a === '你' ? l.b : (l.b === '你' ? l.a : null);
    return other != null && resolveEntityRef(other).name === activeChar;
}
// 关系线上显示的关系文字：用户与角色 → 时间卡阶段；其他人物 → 关系线自己的文字
function lineRelationText(l) {
    if (isUserCharLine(l)) return relationText() || '未表白';
    return (l && l.current && l.current.relationship) || '未知';
}

// 【永记】解析：按「；」拆条，去掉「无」
function extractPinned(text) {
    const m = String(text).match(/【永记】\s*([^\n]+)/);
    if (!m || !m[1]) return [];
    return m[1].split(/[；;]/).map(x => x.trim()).filter(x => x && x !== '无' && x.length >= 4);
}
const PINNED_MAX = 40;
const pinNorm = (t) => String(t || '').replace(/[\s，。、；;,.!！?？「」“”"'（）()]/g, '');
// 合并进永不遗忘清单：与已有条目相同或互相包含的不重复记
function applyPinned(list, src, srcIdx, srcSig) {
    if (!Array.isArray(settings.pinnedFacts)) settings.pinnedFacts = [];
    let added = 0;
    for (const text of list) {
        const n = pinNorm(text);
        if (!n) continue;
        if (settings.pinnedFacts.some(p => { const o = pinNorm(p.text); return o === n || o.includes(n) || n.includes(o); })) continue;
        settings.pinnedFacts.push({ id: uid(), text: text.slice(0, 120), day: settings.storyDay, time: Date.now(), src, srcIdx, srcSig });
        added++;
    }
    // 超上限时先挤掉最早的自动条目，手动添加的保留
    while (settings.pinnedFacts.length > PINNED_MAX) {
        const k = settings.pinnedFacts.findIndex(p => !p.manual);
        settings.pinnedFacts.splice(k >= 0 ? k : 0, 1);
    }
    return added;
}
function buildPinnedBlock() {
    const list = Array.isArray(settings.pinnedFacts) ? settings.pinnedFacts : [];
    if (!list.length) return '';
    const lines = [];
    let used = 0;
    for (let i = list.length - 1; i >= 0; i--) { // 预算 900 字：从新往旧放
        const p = list[i];
        const line = '- ' + (p.day != null && !/第\s*\d+\s*天/.test(p.text) ? '第' + p.day + '天：' : '') + p.text; // 正文里已写明天数就不再加前缀
        if (used + line.length > 900 && lines.length) break;
        lines.unshift(line); used += line.length;
    }
    return lines.join('\n');
}

function extractAnniversary(text) {
    const m = String(text).match(/【纪念日】\s*([^\n]+)/);
    if (!m || !m[1]) return null;
    const raw = m[1].trim();
    if (!raw || raw === '无') return null;
    const segs = raw.split(/[：:]/);
    if (segs.length >= 2) return { name: segs[0].trim(), reason: segs.slice(1).join('：').trim() };
    return { name: raw, reason: '' };
}
// 别名表：{ 别名: 正式名 }，由摘要模型识别（【别名】行），用户可在人物页修改
function canonicalName(name) {
    let n = String(name || '').trim();
    const map = settings.aliases || {};
    for (let i = 0; i < 3 && map[n] && map[n] !== n; i++) n = map[n]; // 最多跟 3 层，防止循环
    return n;
}
function applyAliases(pairs) {
    if (!Array.isArray(pairs) || !pairs.length) return;
    settings.aliases = settings.aliases || {};
    for (const { a, b } of pairs) {
        if (a && b && a !== b && canonicalName(b) !== a) settings.aliases[a] = b;
    }
}
// 解析【别名】「别名=正式名；…」→ [{a,b}]
function extractAliases(text) {
    const m = String(text).match(/【别名】\s*([^\n]+)/);
    if (!m || !m[1] || m[1].trim() === '无') return [];
    return m[1].split(/[；;]+/).map(seg => seg.split('=')).filter(p => p.length === 2)
        .map(([a, b]) => ({ a: a.trim(), b: b.trim() })).filter(x => x.a && x.b && x.a !== '无' && x.b !== '无');
}
// 解析【对话归属】「台词前缀|说话人」→ [{ line, speaker }]（只保留有名字的）
function extractAttribution(text) {
    const m = String(text).match(/【对话归属】\s*([^\n]+)/);
    if (!m || !m[1] || m[1].trim() === '无') return [];
    return m[1].split(/[；;]+/).map(seg => seg.split(/[|｜]/)).filter(p => p.length === 2)
        .map(([line, speaker]) => ({ line: line.trim(), speaker: canonicalName(speaker) }))
        .filter(x => x.line && x.speaker && x.speaker !== '无');
}

// 从总结结果里解析【人物档案】行 → [{ name, age, note, world, timeline, identity, body, mind, goal, secret, promise }]（过滤代词/空名/「无」；「空」保留为清除标记）
function extractEntityInfos(text) {
    const m = String(text).match(/【人物档案】\s*([^\n]+)/);
    if (!m || !m[1]) return [];
    const raw = m[1].trim();
    if (!raw || raw === '无') return [];
    const FIELDS = ['name', 'age', 'note', 'world', 'timeline', 'identity', 'body', 'mind', 'goal', 'secret', 'promise'];
    const infos = [];
    for (const seg of raw.split(/[；;]+/)) {
        const parts = seg.split(/[|｜]/).map(s => s.replace(/^[「『"']+|[」』"']+$/g, '').trim());
        const info = {};
        for (let i = 0; i < FIELDS.length; i++) {
            const v = (parts[i] || '').trim();
            info[FIELDS[i]] = (v === '空') ? '空' : ((v && v !== '无' && v !== '未知') ? v : '');
        }
        const name = String(info.name || '').trim();
        if (!name || ENTITY_PRONOUNS.has(name)) continue;
        infos.push(info);
    }
    return infos;
}
// 身份域匹配得分：逐字段（世界/时间线/身份）比较，score=双方都非空且完全一致的字段数，overlap=双方都非空的字段数
function entityDomainScore(a, b) {
    let score = 0, overlap = 0;
    for (const f of ['world', 'timeline', 'identity']) {
        const av = String(a[f] || '').trim();
        const bv = String(b[f] || '').trim();
        if (av && bv) {
            overlap++;
            if (av === bv) score++;
        }
    }
    return { score, overlap };
}
// 从一条人物信息构建全新实体（「空」/空值都归一为 ''）
function entityFromInfo(name, info) {
    const clean = v => (v && v !== '空') ? v : '';
    return {
        id: uid(), name,
        age: clean(info.age), note: clean(info.note),
        world: clean(info.world), timeline: clean(info.timeline), identity: clean(info.identity),
        body: clean(info.body), mind: clean(info.mind), goal: clean(info.goal), secret: clean(info.secret), promise: clean(info.promise),
    };
}
// 合并一条人物信息到实体：稳定字段只补空、不覆盖手填；状态字段快照式（非空替换、「空」清空、「无」保留）
function applyEntityInfo(e, info) {
    let changed = false;
    for (const k of ENTITY_STABLE_FIELDS) {
        if (!e[k] && info[k] && info[k] !== '空') { e[k] = info[k]; changed = true; }
    }
    for (const k of ENTITY_STATE_FIELDS) {
        if (info[k] === '空') { if (e[k] !== '') { e[k] = ''; changed = true; } }
        else if (info[k]) { if (e[k] !== info[k]) { e[k] = info[k]; changed = true; } }
    }
    return changed;
}
// 把人物档案信息合并进角色实体：
//   新名字 → 新建实体；
//   唯一同名 → 先比身份域：双方都有的域全部一致或有一方没给域 → 合并（稳定字段补空、状态字段快照替换）；域完全不同 → 新建独立实体；部分一致部分冲突 → 排队待人工确认；
//   同名多个 → 按身份域（世界/时间线/身份）匹配：唯一最佳命中 → 合并；无任何命中但模型给了身份域 → 默认新建独立实体；并列最高分或没给身份域 → 排队待人工确认
function mergeEntityInfos(infos, src, srcIdx, srcSig) {
    if (!Array.isArray(infos)) return;
    for (const info of infos) {
        const name = canonicalName(info.name);
        if (!name) continue;
        const matches = settings.entities.filter(e => e.name === name);
        // 只有双方都写了「世界」且不是同一个世界，才视为不同的人（多世界卡才会出现）；其余同名一律合并到最早的那条。
        // 之前按身份/时间线文字比对，措辞稍有不同就新建一个同名人物，导致大量重复。
        const fits = matches.filter(e => !worldConflict(info.world, e.world));
        if (!fits.length) {
            settings.entities.push(stampSrc(entityFromInfo(name, info), src, srcIdx, srcSig));
        } else {
            const e = fits[0];
            if (applyEntityInfo(e, info)) stampSrc(e, src, srcIdx, srcSig);
        }
    }
}
// 排队待人工确认的同名角色归属（同名已有未处理项则去重，不重复排队）
function queueEntityAssignment(info, matches) {
    if (settings.pendingEntityAssignments.some(p => p.name === info.name)) return;
    settings.pendingEntityAssignments.push({
        id: uid(),
        name: info.name,
        age: info.age || '', note: info.note || '',
        world: info.world || '', timeline: info.timeline || '', identity: info.identity || '',
        body: info.body || '', mind: info.mind || '', goal: info.goal || '', secret: info.secret || '', promise: info.promise || '',
        candidates: matches.map(e => e.id),
    });
}

// ---------------- 剧情一致性检查 ----------------
// 本地（免费、不调模型）时间冲突启发式：时间线/记忆里出现「第N天」晚于当前天 → 时间倒退/超前冲突
// 两条时间线之间的空档（prev 与 day 之间不含两端）里，有没有任何时间线事件或记忆覆盖
function gapHasRecord(prev, day) {
    for (let d = prev + 1; d < day; d++) {
        const { facts, memCount } = dayFacts(d);
        if (facts.length || memCount) return true;
    }
    return false;
}
function localConsistencyCheck() {
    const items = [];
    const cur = settings.storyDay;
    if (cur == null) return items;
    const seen = new Set();
    let prev = null;
    for (const e of settings.timeline) {
        if (e.day == null) continue;
        if (prev != null && e.day < prev) {
            const text = '时间线出现倒退：「第' + e.day + '天」' + (e.event ? '（' + e.event + '）' : '') + '排在「第' + prev + '天」之后，可能是回忆被记成了当前进度';
            if (!seen.has(text)) { seen.add(text); items.push({ type: 'time', text }); }
        } else if (prev != null && e.day - prev > TIMELINE_JUMP_WARN && !gapHasRecord(prev, e.day)) {
            const text = '时间线从「第' + prev + '天」直接跳到「第' + e.day + '天」' + (e.event ? '（' + e.event + '）' : '') + '，中间缺了' + (e.day - prev - 1) + '天';
            if (!seen.has(text)) { seen.add(text); items.push({ type: 'time', text }); }
        }
        prev = e.day;
    }
    for (const e of settings.timeline) {
        if (e.day != null && e.day > cur) {
            const text = '时间线记录到「第' + e.day + '天」' + (e.event ? '（' + e.event + '）' : '') + '，但当前剧情才进行到第' + cur + '天';
            if (!seen.has(text)) { seen.add(text); items.push({ type: 'time', text }); }
        }
    }
    // 最新一条 AI 回复里的相对时间（昨天/前天/N天前）→ 换算成第几天 → 对照时间轴有没有那天的记录
    const lastMsg = Array.isArray(chat) ? chat[chat.length - 1] : null;
    if (lastMsg && !lastMsg.is_user && !lastMsg.is_system && typeof lastMsg.mes === 'string' && settings.timeline.length) {
        const firstDay = Math.min(...settings.timeline.filter(e => e.day != null).map(e => e.day), cur);
        for (const r of parseRelativeDayRefs(lastMsg.mes)) {
            const target = cur + r.offset;
            if (target < 0 || target < firstDay) {
                const text = '文中提到「' + r.word + '」（对应第' + target + '天），早于时间轴记录的起点（第' + firstDay + '天），请确认';
                if (!seen.has(text)) { seen.add(text); items.push({ type: 'time', text }); }
                continue;
            }
            const { facts, memCount } = dayFacts(target);
            if (!facts.length && !memCount) {
                const text = '文中提到「' + r.word + '」（对应第' + target + '天），但时间轴和记忆里没有那天的记录，请确认是否真有此事';
                if (!seen.has(text)) { seen.add(text); items.push({ type: 'time', text }); }
            }
        }
    }
    for (const m of settings.permanentMemories) {
        if (m.storyDay != null && m.storyDay > cur) {
            const text = '记忆里有「第' + m.storyDay + '天」的内容，但当前剧情才进行到第' + cur + '天';
            if (!seen.has(text)) { seen.add(text); items.push({ type: 'time', text }); }
        }
    }
    return items;
}

// ---------------- 时间数据修复（只修结构化时间数据，绝不改写模型生成的文本；每次修正都留记录） ----------------
function logTimeFix(text) {
    settings.timeFixLog.push({ time: Date.now(), text });
    if (settings.timeFixLog.length > 30) settings.timeFixLog.splice(0, settings.timeFixLog.length - 30);
}

// 修复规则：① 同一天里重复的时间线事件只留一条；② 超过当前天数的时间线/记忆天数压回当前天数（保留原始值）；
// ③ 记忆缺天数时，按剧情时间和时间线对上号补回。返回修复条数
function repairTimeData() {
    const cur = settings.storyDay;
    let n = 0;
    const norm = t => String(t || '').replace(/\s+/g, '');
    const keys = new Set();
    const kept = [];
    for (const e of settings.timeline) {
        const k = e.day + '|' + (norm(e.event) || (e.time + '|' + e.location));
        if (keys.has(k)) { n++; logTimeFix('删除重复的时间线条目：' + (e.day != null ? '第' + e.day + '天 ' : '') + (e.event || e.time || e.location)); continue; }
        keys.add(k);
        kept.push(e);
    }
    settings.timeline = kept;
    if (cur != null) {
        for (const e of settings.timeline) {
            if (e.day != null && e.day > cur) {
                logTimeFix('时间线条目「' + (e.event || e.time || '') + '」从第' + e.day + '天压回当前第' + cur + '天');
                e.origDay = e.day; e.day = cur; n++;
            }
        }
        for (const m of settings.permanentMemories) {
            if (m.storyDay != null && m.storyDay > cur) {
                logTimeFix('一条记忆的天数从第' + m.storyDay + '天压回当前第' + cur + '天');
                m.storyDay = cur; m.day = cur; if (m.dayTo != null && m.dayTo > cur) m.dayTo = cur; if (m.dayFrom != null && m.dayFrom > cur) m.dayFrom = cur; n++;
            }
        }
    }
    for (const m of settings.permanentMemories) {
        if (m.storyDay != null || !m.storyTime) continue;
        const hit = settings.timeline.find(e => e.day != null && e.time === m.storyTime);
        if (hit) { m.storyDay = hit.day; m.day = hit.day; logTimeFix('按剧情时间「' + m.storyTime + '」给一条记忆补上第' + hit.day + '天'); n++; }
    }
    return n;
}

function runTimeRepair(manual) {
    const n = repairTimeData();
    if (n) {
        saveSettings();
        refreshLocalChecks();
        updatePromptInjection();
        renderMemories();
        renderTimeAxis();
        if (manual) toastr.success('已修复 ' + n + ' 处时间数据（详情见控制台 / 修复记录）');
    } else if (manual) {
        toastr.info('时间数据没有发现需要修复的地方');
    }
    return n;
}

// 解析模型一致性检查输出 → [{ type, text }]
function parseChecks(text) {
    const items = [];
    const s = String(text || '').trim();
    if (!s || s === '无' || s === '无冲突') return items;
    for (const rawLine of s.split(/\n/)) {
        const line = rawLine.replace(/^[-*•·\d.、)\s]+/, '').trim();
        if (!line || line === '无') continue;
        const m = line.match(/^(时间冲突|状态冲突|其他)\s*[：:]\s*(.+)$/);
        let type = 'other', desc = line;
        if (m) {
            type = m[1] === '时间冲突' ? 'time' : (m[1] === '状态冲突' ? 'state' : 'other');
            desc = m[2].trim();
        }
        if (!desc) continue;
        items.push({ type, text: desc });
    }
    return items;
}

// 每次总结后刷新本地（免费）时间冲突检查，合并进现有结果：本地项重算，AI 的状态冲突项保留
// 本地检查结果去掉用户已忽略的；已忽略但当前不再出现的条目顺手清掉（情况消失后再出现时视为新问题）
function activeLocalChecks() {
    const all = localConsistencyCheck();
    const texts = new Set(all.map(i => i.text));
    settings.ignoredChecks = settings.ignoredChecks.filter(t => texts.has(t));
    const ign = new Set(settings.ignoredChecks);
    return all.filter(i => !ign.has(i.text));
}
function ignoreLocalChecks(items) {
    for (const c of items) {
        if (c.type === 'time' && !settings.ignoredChecks.includes(c.text)) settings.ignoredChecks.push(c.text);
    }
    if (settings.ignoredChecks.length > 100) settings.ignoredChecks.splice(0, settings.ignoredChecks.length - 100);
}
function refreshLocalChecks() {
    const aiItems = settings.checks.filter(c => c.type !== 'time');
    const merged = [];
    const seen = new Set();
    for (const it of [...aiItems, ...activeLocalChecks()]) {
        if (seen.has(it.text)) continue;
        seen.add(it.text);
        merged.push(it);
    }
    settings.checks = merged.slice(0, 20).map(t => ({ id: t.id || uid(), type: t.type, text: t.text, day: settings.storyDay }));
    saveSettings();
    renderChecks();
}

// 手动「立即检查」：调一次模型，对照时间轴/时间线/世界状态/记忆排查矛盾（不往每轮正文里塞）
async function runConsistencyCheck() {
    if (isSummarizing) return; // 复用并发锁，防止连点/与总结抢跑
    if (!taskConfigured('memory_summary')) { toastr.warning('请先在「模型」页给「记忆总结」任务配好模型（一致性检查不回退聊天 API）'); return; }
    activateCharacter();
    const keyBefore = currentDataKey();
    const stBefore = settings;
    isSummarizing = true;
    toastr.info('正在检查剧情一致性…', undefined, { timeOut: 1500 });
    try {
        const anchor = '当前剧情时间轴：第' + (settings.storyDay != null ? settings.storyDay : '?') + '天'
            + (settings.storyTime ? ' · ' + settings.storyTime : '') + (settings.storyLocation ? ' · ' + settings.storyLocation : '');
        const tlLines = settings.timeline.length
            ? settings.timeline.map(e => '第' + (e.day != null ? e.day : '?') + '天' + (e.time ? ' ' + e.time : '') + (e.location ? ' ' + e.location : '') + (e.event ? '：' + e.event : '')).join('\n')
            : '（暂无时间线）';
        const worldLines = settings.worldState.length ? worldStateLines(worldStateByCat()) : '（暂无世界状态）';
        const memLines = settings.permanentMemories
            .map(m => (m.storyTime ? m.storyTime + '：' : '') + m.text)
            .slice(-30).join('\n\n') || '（暂无记忆）';
        const systemPrompt = [
            '你是剧情一致性检查员。请对比「当前时间轴」与「已有时间线/世界状态/记忆」，找出剧情中的矛盾冲突。只输出冲突清单，确实没有就只输出「无」。',
            '',
            anchor,
            '',
            '已有时间线：\n' + tlLines,
            '',
            '当前世界状态：\n' + worldLines,
            '',
            '近期记忆：\n' + memLines,
            '',
            '逐行输出发现的冲突，格式「类型：描述」，类型取「时间冲突」「状态冲突」「其他」。示例：「时间冲突：记忆里第12天发生的事，但当前才第10天」「状态冲突：林昭第8天已离开京城，第10天却仍在京城」。最多列 10 条，确实没有就只写「无」。',
        ].join('\n');
        const result = await callLLM({ prompt: '请给出剧情一致性检查结果。', systemPrompt });
        if (currentDataKey() !== keyBefore || settings !== stBefore) { console.warn('[Serendipity] 检查期间切换了聊天，结果已丢弃'); return; }
        const merged = [];
        const seen = new Set();
        for (const it of [...parseChecks(result), ...activeLocalChecks()]) {
            if (seen.has(it.text)) continue;
            seen.add(it.text);
            merged.push(it);
        }
        settings.checks = merged.slice(0, 20).map(t => ({ id: uid(), type: t.type, text: t.text, day: settings.storyDay }));
        saveSettings();
        renderChecks();
        updatePromptInjection();
        toastr.success(settings.checks.length ? ('发现 ' + settings.checks.length + ' 处剧情冲突，见「检查」页') : '未发现剧情冲突');
    } catch (e) {
        console.error('[Serendipity] 一致性检查失败：', e);
        toastr.error('一致性检查失败');
    } finally {
        isSummarizing = false;
    }
}

// 把一组记忆合并成一段文本（带序号），用于晋级时“清空并总结”
const LONG_MEMORY_TARGET = 900; // 压缩后长期记忆的目标字数
const MEMORY_INJECT_MAX = 6000; // 记忆注入正文的字数预算
// 去掉对长期保存没意义的行（天气/衣着/重要度）；短期记忆原样注入，衣着在近期还有连续性价值
function stripMemoryNoise(text) {
    return String(text || '').replace(/^【(?:天气|角色衣着|用户衣着|重要度)】[^\n]*\n?/gm, '').trim();
}
function mergeEntries(arr) {
    return arr.map((m, i) => `(${i + 1}) ${m.text}`).join('\n\n');
}

// 在永久记忆档里按 id 查找某条记忆（用于编辑/保存）
function findMemory(id) {
    return (Array.isArray(settings.permanentMemories) ? settings.permanentMemories : []).find(x => x.id === id) || null;
}

// 记忆覆盖的天数范围 [起, 止]：短期记忆是单个时刻（起=止），长期记忆是合并来的区间
function memDayRange(m) {
    if (!m) return [null, null];
    const to = (m.dayTo != null) ? m.dayTo : (m.storyDay != null ? m.storyDay : null);
    const from = (m.dayFrom != null) ? m.dayFrom : to;
    return [from, to];
}
function memDayLabel(m) {
    const [f, t] = memDayRange(m);
    if (f == null && t == null) return '';
    return (f != null && t != null && f !== t) ? '第' + f + '–' + t + '天' : '第' + (t != null ? t : f) + '天';
}

// 记忆晋级：已废弃（板块B 推倒短期/长期两档）——永久记忆只叠加、不合并、不清空，永远返回未晋级。
function promoteMemories() {
    return { toLong: false };
}

// 长期记忆压缩：晋级时只是把 10 条原文拼接，这里让模型合并成一段精炼文本，避免长期记忆越攒越长。
// 失败/结果不合格就保留拼接原文；压缩前的原文留在 rawText 里
async function compressLongMemory(longId, sources, key, st) {
    if (!longId || !Array.isArray(sources) || sources.length < 2) return;
    const input = sources.map((m, i) => '(' + (i + 1) + ') 【' + [memDayLabel(m), m.storyTime, m.storyLocation].filter(Boolean).join(' · ') + '】\n' + stripMemoryNoise(m.text)).join('\n\n');
    const orig = mergeEntries(sources);
    try {
        const out = await callLLM({
            prompt: input,
            systemPrompt: [
                '你是剧情记忆压缩助手。下面是按时间顺序排列的若干段剧情记忆，请合并成一段连贯、精炼的「长期记忆」。',
                '必须保留：每件事发生在第几天/什么时间/什么地点、人物之间的关系与好感变化、约定与承诺（含是否完成）、重要物品的得失、重大转折与秘密。',
                '可以删去：天气、衣着等琐碎描写，以及重复表述。按时间顺序写，事件不要合并成含糊的「期间」。',
                '只输出压缩后的正文，不要标题、解释、序号。控制在 ' + LONG_MEMORY_TARGET + ' 字以内。',
            ].join('\n'),
        });
        const text = String(out || '').replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '').trim();
        if (currentDataKey() !== key || settings !== st) return;
        const m = settings.longMemories.find(x => x.id === longId);
        if (!m || m.rawText) return;
        if (text.length < 80 || text.length > orig.length * 0.9) return; // 太短像拒答、没变短就没意义
        m.rawText = m.text;
        m.text = text;
        saveSettings();
        updatePromptInjection();
        renderMemories();
        scheduleSemanticSync();
    } catch (e) {
        console.warn('[Serendipity] 长期记忆压缩失败，保留原文：', e);
    }
}

// ---------------- 重新生成/滑动/删除 → 按来源定向失效（不再整批回滚） ----------------
// 记忆/时间线条目带上「来源消息签名 src + 下标提示 srcIdx」。来源消息被重roll/删除后，
// 只失效来源命中的条目；绝不因任意签名不匹配整批恢复旧快照（那会让无关记忆连带消失）。
// 无法确定来源的旧条目一律保留（宁可多留一条，也不静默清空）。

function messageSig(m) {
    if (!m) return '';
    return [m.gen_started || '', m.send_date || '', m.swipe_id == null ? 0 : m.swipe_id].join('|');
}
// ---------------- 事务状态机（P08）：逐批次记录有界，总结/压缩各自独立，失败不改已提交边界 ----------------
function recordSummaryTx(tx) {
    if (!settings || !Array.isArray(settings.summaryTransactions)) return;
    settings.summaryTransactions.push(tx);
    if (settings.summaryTransactions.length > TX_LIMIT) settings.summaryTransactions.splice(0, settings.summaryTransactions.length - TX_LIMIT);
}
function recordCompressionTx(tx) {
    if (!settings || !Array.isArray(settings.compressionTransactions)) return;
    settings.compressionTransactions.push(tx);
    if (settings.compressionTransactions.length > TX_LIMIT) settings.compressionTransactions.splice(0, settings.compressionTransactions.length - TX_LIMIT);
}
// 收敛一次总结事务：只有 committed 更新 lastSuccessfulAt；failed_retryable/invalidated 一律回到 idle、清 pendingBatchId，
// 且绝不推进 lastCommittedMessageKey/lastSummaryIndex（那些游标只在 summarizeLastRound 的成功路径里写）
function settleSummaryTx(tx, status, error) {
    if (tx) { tx.status = status; tx.error = error || ''; }
    if (settings && settings.summaryState) {
        settings.summaryState.status = 'idle';
        settings.summaryState.pendingBatchId = '';
        if (status === 'committed') settings.summaryState.lastSuccessfulAt = Date.now();
    }
}
// 收敛一次压缩事务：失败/中止回到 idle；lastCommittedArchiveId 只在压缩成功路径写
function settleCompressionTx(tx, status, error) {
    if (tx) { tx.status = status; tx.error = error || ''; }
    if (settings && settings.compressionState) settings.compressionState.status = 'idle';
}
// 对照当前聊天：失效「来源消息已不在/已被替换」的记忆与时间线条目，返回是否有变动
function reconcileWithChat() {
    if (!settings || isSummarizing || !Array.isArray(chat) || !chat.length) return false;
    // 当前聊天里所有消息的「内容签名」集合（位置无关、正常对话期间稳定）+「时间戳签名」集合（旧条目回退用）。
    // 内容签名才是可靠的来源身份：只有消息被重roll/删除/原地编辑才会从集合里消失；时间戳（gen_started/send_date）
    // 在普通生成过程中会漂移，拿它判来源会误删记忆。因此优先用内容签名，仅在旧条目没有内容签名时才退回时间戳。
    const live = new Set();
    const liveContent = new Set();
    for (const m of chat) {
        if (!m) continue;
        const s = messageSig(m);
        if (s) live.add(s);
        const cs = contentSignature(m && m.mes);
        if (cs) liveContent.add(cs);
    }
    let changed = false;
    let minSrcIdx = Infinity;
    // 来源是否失效：只看内容签名 srcSig（位置无关、正常对话期间稳定）。没有内容签名的旧条目一律保留——
    // messageSig 用 gen_started/send_date/swipe_id 拼，正常生成中会漂移，拿它判来源会误删正常总结出的记忆。
    const sourceGone = (src, srcSig) => {
        if (typeof srcSig === 'string' && srcSig) {
            if (liveContent.has(srcSig)) return false;
            // 容错：正文若因标点/格式微调导致内容签名未直接命中，但身份键明确在当前聊天且非空特征（排除 ||0），不误删
            if (src && src !== '||0' && live.has(src)) return false;
            return true;
        }
        return false;
    };
    const dropStale = (arr) => {
        if (!Array.isArray(arr)) return;
        const now = Date.now();
        for (let i = arr.length - 1; i >= 0; i--) {
            const e = arr[i];
            if (!e) continue;
            // 刚写入成功的条目增加 15 秒保护冷却期，避免生成定稿微调产生瞬时竞态误删
            if (e.time && (now - e.time < 15000) && e.src && live.has(e.src)) continue;
            const hasSrc = typeof e.src === 'string' && e.src;
            const hasSrcSig = typeof e.srcSig === 'string' && e.srcSig;
            if (!hasSrc && !hasSrcSig) continue; // 无法确定来源的旧条目一律保留（宁可多留，也不静默清空）
            if (sourceGone(e.src, e.srcSig)) {
                if (typeof e.srcIdx === 'number' && e.srcIdx < minSrcIdx) minSrcIdx = e.srcIdx;
                arr.splice(i, 1);
                changed = true;
            }
        }
    };
    dropStale(settings.permanentMemories);
    dropStale(settings.timeline);
    dropStale(settings.pinnedFacts);
    dropStale(settings.charHistory); // 每层摘要记了来源：这层被重说 / 删除 / 编辑后撤掉，下一轮按新内容重写
    // 结构化状态来源失效：人物实体 / 关系线历史条目（P1）只标「待核对」不删除，
    // 避免重roll/删除一条消息连带抹掉其它轮次合并进同一实体的字段或整条关系线的 append-only 历史。
    if (Array.isArray(settings.entities)) {
        for (const e of settings.entities) {
            if (!e.needsReview && sourceGone(e.src, e.srcSig)) { e.needsReview = true; changed = true; }
        }
    }
    if (Array.isArray(settings.relationshipLines)) {
        for (const l of settings.relationshipLines) {
            let flagged = false;
            for (const h of (l && Array.isArray(l.history) ? l.history : [])) {
                if (!h.needsReview && sourceGone(h.src, h.srcSig)) { h.needsReview = true; flagged = true; changed = true; }
            }
            if (flagged && !l.needsReview) { l.needsReview = true; changed = true; }
        }
    }
    if (Array.isArray(settings.worldState)) {
        for (const w of settings.worldState) {
            if (!w.needsReview && sourceGone(w.src, w.srcSig)) { w.needsReview = true; changed = true; }
        }
    }
    if (Array.isArray(settings.storylines)) {
        for (const sl of settings.storylines) {
            if (!sl.needsReview && sourceGone(sl.src, sl.srcSig)) { sl.needsReview = true; changed = true; }
        }
    }
    // C05/M07：归档来源消息被重roll/删除 → 标记「待核对」（保留原文，不自动删归档）；
    // 旧归档没有 srcKeys 的一律保留不判，避免误伤历史数据
    let archChanged = false;
    if (Array.isArray(settings.summaryArchive)) {
        for (const a of settings.summaryArchive) {
            if (!a || !Array.isArray(a.srcKeys) || !a.srcKeys.length) continue;
            if (!a.needsReview && a.srcKeys.some(k => !live.has(k))) {
                a.needsReview = true;
                archChanged = true;
            }
        }
    }
    if (!changed && !archChanged) return false;
    if (changed) {
        // 水位线退回到最早失效来源之前，让被重roll/删除的消息按新内容重新总结
        if (minSrcIdx !== Infinity) {
            settings.lastSummaryIndex = Math.max(-1, minSrcIdx - 1);
            settings.lastCommittedMessageKey = ''; // 身份键作废，按新内容重新总结时重算
        }
        settings.roundsSinceSummary = Math.max(0, (settings.summarizeEvery || 1) - 1); // 下一次生成结束立即重新总结
    }
    refreshLocalChecks();
    updatePromptInjection();
    renderMemories();
    renderTimeAxis();
    renderPeople();
    renderStorylines();
    renderCompressResult(); // 归档「待核对」标记要立刻反映到面板
    saveSettings(); // 失效防抖落盘，别只存在内存里等下一次防抖保存（刷新/更新前由 reloadOnUpdate 兜底）
    if (changed && archChanged) toastr.info('检测到消息被重新生成/删除：已撤销对应来源的记忆/时间轴，并把受影响的剧情摘要标记为待核对');
    else if (changed) toastr.info('检测到消息被重新生成/删除，已撤销对应来源的记忆与时间轴，将按新内容重新总结');
    else toastr.warning('检测到消息被重新生成/删除，且与已归档的剧情摘要范围重叠：相关摘要已标记待核对（原文仍可回看）');
    return true;
}

// 总结水位线（下一次总结的起始下标 = 上次总结到的消息下标 + 1）。
// 优先用已提交的消息身份键回推（重roll/删除后依然精确）；身份键对不上时退回下标兜底（旧数据迁移/对账未跑）。
function summaryBoundaryIndex() {
    if (!Array.isArray(chat) || !chat.length) return 0;
    const key = settings.lastCommittedMessageKey;
    if (typeof key === 'string' && key && key !== '||0') {
        for (let i = chat.length - 1; i >= 0; i--) {
            if (messageSig(chat[i]) === key) return i + 1;
        }
    }
    const w = settings.lastSummaryIndex;
    if (w == null || w < 0) return 0;
    // M02：旧下标只当候选边界，越界（消息被删后旧下标超出当前长度）则视为「无进度」，交给调用方回退到最近一轮
    if (w >= chat.length) return chat.length;
    return w + 1;
}

// 水位线之后是否出现了新的 AI 回复（越界视为有，交给总结去修正水位线）
function hasUnsummarizedChat() {
    if (!Array.isArray(chat) || chat.length < 2) return false;
    // 优先用身份键定位水位线（重roll/删除后下标会漂移，键更稳）；键失效退回下标兜底
    let w = settings.lastSummaryIndex;
    const key = settings.lastCommittedMessageKey;
    if (typeof key === 'string' && key && key !== '||0') {
        for (let i = chat.length - 1; i >= 0; i--) {
            if (messageSig(chat[i]) === key) { w = i; break; }
        }
    }
    if (w == null || w < 0 || w >= chat.length) return true;
    for (let i = chat.length - 1; i > w; i--) {
        const m = chat[i];
        if (m && !m.is_user && !isSysMsg(m) && typeof m.mes === 'string' && m.mes.trim()) return true;
    }
    return false;
}

// 水位线之后未处理历史的累计 token（token 触发判定用；含每条消息固定开销）。无未处理内容时为 0。
function pendingSummaryTokens() {
    if (!Array.isArray(chat) || chat.length < 2) return 0;
    const start = summaryBoundaryIndex();
    return sumMessageTokens(chat.slice(Math.max(0, start)).map(m => ({ m })).filter(x => x.m && typeof x.m.mes === 'string' && x.m.mes.trim() && !isSysMsg(x.m)));
}

const SUMMARY_TRANSCRIPT_MAX = 10000; // 单次总结发给模型的对话字数默认上限（可在「记忆」页按模型上下文调整）
const SUMMARY_FAIL_LIMIT = 3;         // 同一聊天连续失败这么多次后提醒一次（不再跳过：余额不足/接口故障时不丢记忆，恢复后自动补上）
const summaryFailStreak = {};
function noteSummaryFailure(st, key, lastIdx) {
    summaryFailStreak[key] = (summaryFailStreak[key] || 0) + 1;
    if (summaryFailStreak[key] < SUMMARY_FAIL_LIMIT) return;
    summaryFailStreak[key] = 0;
    // 不推进 lastSummaryIndex（不跳过这段对话）：余额不足/接口临时故障时，内容保留待总结，
    // 水位线不动，API 恢复后下一次总结会自动把这段补上，避免「连续消失几条记忆」。
    toastr.warning('记忆总结已连续失败 ' + SUMMARY_FAIL_LIMIT + ' 次（余额不足/接口故障等），内容不会写入也不会被跳过，API 恢复后会自动补上；请检查 API（模型页 → API 提供方）', undefined, { timeOut: 10000 });
}

async function summarizeLastRound() {
    // 上一轮总结还没跑完：不直接跳过，而是记一笔「还有一轮待总结」，等当前跑完再补，避免这一轮被并进下一轮
    if (isSummarizing) { summaryPending = true; return; }
    activateCharacter(); // 每次总结前重新绑定到当前角色，避免切换角色后总结写错档
    reconcileWithChat();
    if (!settings.memoryEnabled) return;
    if (!currentDataKey()) return; // 没有选中角色/群组，没有可写入的档案
    if (!Array.isArray(chat) || chat.length < 2) return;
    if (!taskConfigured('memory_summary')) return; // 未配置记忆总结模型：跳过本次总结，不回退聊天 API

    // 取「上次总结以来」的下一轮（用户+角色一组，开场白并进第一轮）：逐楼总结，一轮一条记忆
    const indexed = chat.map((m, i) => ({ m, i })).filter(x => x.m && typeof x.m.mes === 'string' && x.m.mes.trim() && !isSysMsg(x.m));
    if (indexed.length < 2) return;
    const start = summaryBoundaryIndex();
    let rest = indexed.filter(x => x.i >= start);
    if (rest.length < 2) {
        // 水位线之后没有新对话（重新进入聊天、其他扩展的后台生成等也会触发生成结束事件）：不重复总结
        if (start <= chat.length - 1) return;
        // 水位线越界（消息被删除/回滚等）：退化为最近一轮，避免从此再也不总结
        let lastCharIdx = -1;
        for (let i = indexed.length - 1; i >= 0; i--) { if (!indexed[i].m.is_user) { lastCharIdx = i; break; } }
        if (lastCharIdx < 0) return;
        let userIdx = -1;
        for (let i = lastCharIdx - 1; i >= 0; i--) { if (indexed[i].m.is_user) { userIdx = i; break; } }
        if (userIdx < 0) return;
        rest = [indexed[userIdx], indexed[lastCharIdx]];
    }
    // 逐楼：只总结下一轮（不把后面所有轮并进同一次），一轮写一条记忆、推进一次游标
    const sel = groupIntoRounds(rest)[0];
    if (!sel || sel.length < 2) return;
    const lastMsg = sel[sel.length - 1].m;
    if (lastMsg.is_user) return; // 最后一条是用户消息（尚未回复），跳过

    const lastCharMsg = ([...sel].reverse().find(x => !x.m.is_user) || {}).m;
    const lastUserMsg = ([...sel].reverse().find(x => x.m.is_user) || {}).m;
    if (!lastCharMsg || !lastUserMsg) return;

    // 总结窗口上限：最早一条（开场白/窗口起点）与最新两条一定保留，中间的从新往旧取、超预算就省略更早的。
    // 这样开头不会被「开场白太长」整段丢掉（此前开头只总结两条），也不至于把超长窗口整段发给模型。
    // 任务模型有上下文信息时按 token 预算截断；未知上下文（0）退回原来的按字符上限截断，行为不变。
    const maxLen = settings.summaryTranscriptMax || SUMMARY_TRANSCRIPT_MAX;
    const winBudget = resolveTokenBudget(settings.tokenBudget, getTaskModelContext('memory_summary'));
    const win = buildSummaryWindowBudgeted(sel, winBudget.input, maxLen);
    const transcript = win.transcript;
    if (win.count < win.total) toastr.info('这段对话较长，本次只总结其中 ' + win.count + ' 条（' + (win.total - win.count) + ' 条因过长未纳入记忆）', undefined, { timeOut: 6000 });

    // await 之前先记下「写给谁」和「总结的是哪条消息」，回来后核对，避免切换聊天串档、滑动后签名记错
    const keyBefore = currentDataKey();
    const stBefore = settings;
    const lastIdx = sel[sel.length - 1].i;
    const sigBefore = messageSig(lastMsg);
    let srcSig = contentSignature(lastMsg.mes); // 来源消息内容签名：对账时能检出「原地编辑正文」（不改 swipe_id）
    const srcSigBeforeCall = srcSig; // 诊断：总结请求前的内容签名（提交前重取，判断 mes 是否在请求期间变化）
    const srcMesBeforeCall = String(lastMsg.mes == null ? '' : lastMsg.mes); // 诊断：总结请求前的来源正文快照
    const batchId = uid(); // P08：本次总结批次 ID，失败日志里带上，便于定位影响范围
    // 诊断：这一批的起点若不在已提交游标之后，说明游标回退了，同一段会被重复总结
    const cursorBefore = settings.lastSummaryIndex;
    const regressed = typeof cursorBefore === 'number' && cursorBefore >= 0 && sel[0].i <= cursorBefore;
    if (regressed) console.warn('[Serendipity][诊断] 游标回退：本批从第' + (sel[0].i + 1) + '楼开始，但已提交到第' + (cursorBefore + 1) + '楼');
    const summaryTx = { batchId, status: 'requesting', at: Date.now(), fromFloor: sel[0].i + 1, toFloor: lastIdx + 1, regressed, fromKey: messageSig(sel[0].m), toKey: sigBefore, count: sel.length, error: '', retryable: true };
    recordSummaryTx(summaryTx);
    if (settings.summaryState) { settings.summaryState.status = 'requesting'; settings.summaryState.pendingBatchId = batchId; }
    isSummarizing = true;
    try {
        const { systemPrompt, prompt } = buildSummaryPrompt(transcript, lastUserMsg.name || '用户', charNamesOf(sel, lastCharMsg), settings.storyTime);
        const raw = await callTaskWithFallback('memory_summary', { prompt, systemPrompt });
        if (currentDataKey() !== keyBefore || settings !== stBefore) {
            console.warn('[Serendipity] 总结期间切换了聊天/角色，本次结果已丢弃，不会写入当前聊天');
            settleSummaryTx(summaryTx, 'invalidated', '切换聊天/角色');
            return;
        }
        if (!chat[lastIdx] || messageSig(chat[lastIdx]) !== sigBefore) {
            settings.roundsSinceSummary = Math.max(0, (settings.summarizeEvery || 1) - 1);
            toastr.info('总结期间那条消息被重新生成/删除，本次结果已丢弃，将按新内容重新总结');
            settleSummaryTx(summaryTx, 'invalidated', '消息被重roll/删除');
            return;
        }
        // 提交前重取内容签名：流式输出可能在总结请求期间才把 mes 定稿。若仍用请求前的旧签名，
        // 提交后紧接着的 finally 对账会把刚写入的记忆当成「来源已失效」立即回滚删除
        // （用户反馈：自动总结完立刻弹「检测到消息回退」通知，刚总结的那条被自己删掉）。
        srcSig = contentSignature(chat[lastIdx] && chat[lastIdx].mes);
        if (srcSig !== srcSigBeforeCall) {
            const mesAfter = String(chat[lastIdx] && chat[lastIdx].mes || '');
            console.warn('[Serendipity][诊断] 总结请求期间来源消息正文发生变化（已重取内容签名避免误删）',
                '\n  请求前 srcSig=' + srcSigBeforeCall + '，提交前 srcSig=' + srcSig,
                '\n  请求前 mes 长度=' + srcMesBeforeCall.length + '，提交前 mes 长度=' + mesAfter.length,
                '\n  请求前 mes 前180字=' + JSON.stringify(srcMesBeforeCall.slice(0, 180)),
                '\n  提交前 mes 前180字=' + JSON.stringify(mesAfter.slice(0, 180)));
        }
        // 去掉思维链块，避免推理过程被当成记忆存进去
        const result = String(raw || '').replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '');
        if (result && result.trim()) {
            summaryTx.status = 'validated'; // 结果非空、通过验证：可进入提交阶段（P08）
            // T002 幂等恢复：本批消息已有记忆（src 命中）说明上一轮「数据已写入但游标未提交」，
            // 这里不再重复解析/写入（避免重复记忆/关系线/时间线），直接补提交游标。
            if (hasMemoryForSource(settings, sigBefore)) {
                const commit = await commitSummary({
                    settings,
                    lastIdx,
                    sigBefore,
                    save: saveSettingsImmediate,
                    clearFailStreak: () => { summaryFailStreak[keyBefore] = 0; },
                    onSaveFailed: (phase, e) => console.warn('[Serendipity] 游标补提交保存失败：', e),
                });
                settleSummaryTx(summaryTx, commit.committed ? 'committed' : 'failed_retryable', commit.committed ? '' : '游标补提交失败');
                if (commit.committed) settings.summarizedSources = []; // 游标已推进，标记冗余，清空防无限增长
                updatePromptInjection();
                renderMemories();
                renderTimeAxis();
                if (commit.committed) toastr.success('检测到上一轮总结已写入但游标未提交，已自动补提交');
                else toastr.warning('游标补提交失败，稍后会自动重试');
                return;
            }
            // 解析出新剧情时间，解析失败则沿用上一次（保证时间线不倒退、不丢失）
            let newStoryTime = extractStoryTime(result) || settings.storyTime;
            // 解析结构化时间轴（第X天/地点/重要事情），解析失败则沿用上一次，保证时间轴不倒退
            const axis = alignDayToDate(extractTimeAxis(result), extractStoryTime(result));
            // 写入保护：天数比当前小 = 模型把「回忆过去」写成了当前进度，不回退时间轴、不记成当前条目
            let adv = axis ? checkTimeAdvance(axis.day) : { kind: 'ok' };
            // 已有待确认的大跨度：新总结回到原进度附近 = 上次误判，丢弃；与待确认天数吻合 = 采用
            if (axis && axis.day != null && settings.pendingJump && adv.prev != null) {
                const pj = settings.pendingJump;
                if (adv.kind === 'ok') {
                    settings.pendingJump = null;
                    toastr.info('上次挂起的「跳到第' + pj.day + '天」没有被这次总结印证，已丢弃，时间轴仍按第' + adv.prev + '天推进');
                } else if (axis.day > adv.prev && Math.abs(axis.day - pj.day) <= TIMELINE_JUMP_WARN) {
                    applyPendingJump();
                    adv = { kind: 'ok', prev: settings.storyDay };
                    toastr.info('连续两次总结都指向第' + axis.day + '天附近，已采用这次时间跳跃');
                }
            }
            const jump = adv.kind === 'jump';
            const backward = adv.kind === 'backward' || jump; // 倒退或大跨度：都先不改动时间轴
            // 同一天内时间倒退：新写的时间比当前锚点/时间线已有的更早（如 19:05 早于已发生的 19:08）
            const timeBackward = !backward && !!axis && axis.day != null && settings.storyDay != null && axis.day === settings.storyDay
                && (() => { const nc = extractClock(newStoryTime); const fc = latestClockOnDay(axis.day); return nc != null && fc != null && nc < fc; })();
            // 回忆类事件：只是在追述过去，不是现在发生的场景，不记成当前日期的时间线条目
            const recollection = !!axis && axis.recollection && !backward;
            if (jump) {
                settings.pendingJump = { day: axis.day, period: axis.period || '', location: axis.location || '', storyTime: newStoryTime || '', event: axis.event || '', recollection: !!axis.recollection, from: adv.prev, memIds: [] };
                newStoryTime = settings.storyTime;
                toastr.warning('时间轴想从第' + adv.prev + '天一次跳到第' + axis.day + '天，已先挂起、暂不生效。到面板的时间轴区确认，或下一轮总结仍指向这附近时会自动采用', undefined, { timeOut: 10000 });
            } else if (backward) {
                newStoryTime = settings.storyTime;
                toastr.warning('总结把当前进度写成了第' + axis.day + '天（当前第' + adv.prev + '天），疑似只是回忆过去，已保持时间轴不变', undefined, { timeOut: 8000 });
            } else if (timeBackward) {
                const proposed = newStoryTime; // 回退前模型想写的时间
                newStoryTime = settings.storyTime;
                toastr.warning('总结把当前时间写成了「' + (proposed || '') + '」，比时间线已有的「' + (settings.storyTime || '') + '」更早，疑似倒退，已保持原时间', undefined, { timeOut: 8000 });
            }
            settings.storyTime = newStoryTime;
            if (axis && !backward) {
                if (axis.day != null) settings.storyDay = axis.day;
                if (axis.period) settings.storyPeriod = axis.period;
                if (axis.location) settings.storyLocation = axis.location;
                // 时间轴列表：叠加本段场景（第X天/年月日几时几分/地点/重要事情）；时间取【时间】里的具体时间
                if (recollection) logTimeFix('时间轴事件「' + axis.event + '」看起来是回忆，没有记成第' + settings.storyDay + '天的当前场景');
                else pushTimelineEntry(axis.day, newStoryTime, axis.location, axis.event, axis.period, sigBefore, lastIdx, srcSig);
            }
            // 日记：按这一轮所属的天切段，天数变了就把刚结束的那天挂到待写队列（与 storyDay 是否被手动改动无关）
            if (axis && !backward && axis.day != null) scheduleDiaryForRound(axis.day, sel[0].i);
            // 世界状态：解析并按类别快照合并（「无」保留、「空」清空、有新内容替换）
            applyWorldState(extractWorldState(result), sigBefore, lastIdx, srcSig);
            // 情感线：解析并追加关系变化（无变化/解析失败则不动；历史只追加不改写）
            applyRelationshipChange(extractRelationshipChange(result), sigBefore, lastIdx, srcSig);
            // 剧情线：解析并按线名合并（新线追加、已有线更新状态/进展）
            if (settings.storylineEnabled !== false) applyStorylines(extractStorylines(result), sigBefore, lastIdx, srcSig);
            // 天气 / 关系阶段：天气记到当天，关系只在出现明确表白或分手时变化
            const wx = extractWeather(result);
            if (wx) { settings.storyWeather = wx; if (settings.storyDay != null) { settings.dayWeather = settings.dayWeather || {}; settings.dayWeather[settings.storyDay] = wx; } }
            if (!selected_group) applyRelationStage(extractRelationStage(result)); // 群聊没有单一的恋爱对象，不写时间卡关系
            // 永不遗忘：模型挑出的关键事实，去重后存进清单，每轮必带
            applyPinned(extractPinned(result), sigBefore, lastIdx, srcSig);
            applyAliases(extractAliases(result)); // 别名先生效，之后的人物登记都用正式名
            // 角色实体自动登记（开关开启时）：优先用【人物档案】带出年龄/简介/身份域；模型没输出该行时退回只登记【在场人物】名字
            if (settings.autoRegisterEntities) {
                const infos = extractEntityInfos(result);
                if (infos.length) mergeEntityInfos(infos, sigBefore, lastIdx, srcSig);
                else registerEntities(extractPresentChars(result), sigBefore, lastIdx, srcSig);
            }
            // 已停止收集永久记忆：本轮只做结构化提取（时间轴/世界状态/关系/剧情线/人物实体/一致性检查）。
            // 用轻量标记 summarizedSources 记录「本批来源已处理」，供 commitSummary 幂等恢复（T002），不存正文。
            settings.summaryVersion = (settings.summaryVersion || 0) + 1; // 摘要版本 +1，随记录存，便于追溯
            settings.summarizedSources.push(sigBefore);
            // T002：游标提交移到「数据确认落盘之后」（见下方 commitSummary 两段式提交），
            // 避免保存失败却已把本批消息标记为已完成。
            if (settings.autoFixTime) repairTimeData();
            // T002：两段式提交——先落盘数据（游标保持旧值），确认成功后才推进游标并二次落盘；
            // 任何一段失败都不把本批消息标记为已完成（游标不推进），下次重试靠 hasMemoryForSource 幂等跳过重复写入。
            const commit = await commitSummary({
                settings,
                lastIdx,
                sigBefore,
                save: saveSettingsImmediate,
                clearFailStreak: () => { summaryFailStreak[keyBefore] = 0; },
                onSaveFailed: (phase, e) => console.warn('[Serendipity] ' + (phase === 'data' ? '记忆保存失败' : '游标提交保存失败') + '：', e),
            });
            settleSummaryTx(summaryTx, commit.committed ? 'committed' : 'failed_retryable', commit.committed ? '' : (commit.phase === 'data_save_failed' ? '保存失败' : '游标提交失败'));
            if (commit.committed) settings.summarizedSources = []; // 游标已推进，标记冗余，清空防无限增长
            refreshLocalChecks(); // 先重算本地时间冲突，再注入正文，保证本轮就提醒模型
            updatePromptInjection();
            renderMemories();
            renderTimeAxis();
            renderPeople();
            await processPendingDiary(); // 天数刚推进时，为刚结束的那天写日记（失败留待下轮重试，不阻断）

            // 弹窗提示：总结成功（板块B 已无晋级概念）；逐楼总结——还有未总结的轮就接着补
            const msg = '本轮记忆总结成功';
            if (commit.committed) {
                toastr.success(msg);
                if (hasUnsummarizedChat()) summaryPending = true; // 继续下一轮，直到全部楼层总结完
            } else {
                toastr.warning(msg + (commit.phase === 'data_save_failed' ? '（但保存失败，稍后会自动重试，不会重复写入）' : '（但游标提交失败，刷新后可能重新总结本轮，已写入的记忆不会重复）'));
            }
            updateInjectHint();
        } else {
            // 模型偶发返回空内容：明确提示，不推进水位线（不跳过），下轮会重试这一段
            const rawLen = String(raw || '').length;
            console.warn('[Serendipity] 总结返回空内容：raw=' + rawLen + ' 字符，原始返回前 300 字符：', String(raw || '').slice(0, 300));
            toastr.warning('本轮总结返回空内容（模型返回 ' + rawLen + ' 字符，未写入记忆），稍后会自动重试');
            settleSummaryTx(summaryTx, 'failed_retryable', '空响应(raw=' + rawLen + ')');
            noteSummaryFailure(stBefore, keyBefore, lastIdx);
        }
    } catch (e) {
        console.error('[Serendipity] 记忆总结失败（阶段=总结，batch=' + batchId + '，来源=第' + (lastIdx + 1) + '楼，可重试）：', e);
        settleSummaryTx(summaryTx, 'failed_retryable', safeErrorText(e));
        toastr.error('本轮记忆总结失败：' + safeErrorText(e));
        noteSummaryFailure(stBefore, keyBefore, lastIdx);
    } finally {
        isSummarizing = false;
        // 总结期间若有重新生成/滑动，isSummarizing 会让对账被跳过，这里补一次；
        // 补到回滚后若还有没总结的新内容，或总结期间又有新轮排队，就接着跑下一轮（保证不合并、不丢）
        setTimeout(() => {
            if (!settings) return;
            activateCharacter();
            const rolled = reconcileWithChat();
            const wantNext = summaryPending || (rolled && settings.memoryEnabled && hasUnsummarizedChat());
            summaryPending = false;
            if (wantNext) summarizeLastRound();
        }, 0);
    }
}

// ---------------- 手动楼层区间总结 ----------------
// 把一段历史楼层按「一轮 = 一条用户消息 + 其后连续角色回复」逐组总结成记忆（楼层摘要引擎）。
// 不推进自动总结游标（lastSummaryIndex）、不改当前剧情时间锚点（settings.storyTime/storyDay），
// 只往 settings.permanentMemories 追加条目（永久记忆只叠加，不合并不清空）。
// 注：区间总结的手动入口（起/止楼 + 选模式弹窗）已移除；本引擎保留给「立即总结」逐楼补全复用。

// 把选中的索引化消息按「一轮 = 一条用户消息 + 其后连续角色回复」切组；首条若是角色消息单独成组。
// 摘要里的角色名：单角色取最后一条角色发言；群聊把这一轮所有发言的角色名列出来（用「、」连接）
function charNamesOf(sel, lastCharMsg) {
    const names = [];
    for (const x of (sel || [])) {
        const n = x && x.m && !x.m.is_user && x.m.name ? String(x.m.name) : '';
        if (n && !names.includes(n)) names.push(n);
    }
    if (!selected_group) return (lastCharMsg && lastCharMsg.name) || '角色';
    return names.length ? names.join('、') : '角色';
}
function groupIntoRounds(indexed) {
    const rounds = [];
    let opening = [];   // 首个用户消息之前的角色消息（开场白 #0），并进第一轮
    let cur = null;
    for (const it of indexed) {
        if (it.m.is_user) {
            if (cur) rounds.push(cur);
            cur = opening.concat([it]);
            opening = [];
        } else if (cur) {
            cur.push(it);
        } else {
            opening.push(it);
        }
    }
    if (cur) rounds.push(cur);
    else if (opening.length) rounds.push(opening); // 纯开场白（还没有用户消息）单独成组
    return rounds;
}

async function summarizeManualRange(startFloor, endFloor, mode) {
    if (isSummarizing) { toastr.warning('正在总结中，请稍后再试'); return; }
    activateCharacter(); // 绑定到当前角色/聊天，避免总结写错档
    reconcileWithChat();
    if (!settings.memoryEnabled) return;
    if (!currentDataKey()) return;
    if (!taskConfigured('memory_summary')) { toastr.warning('请先给「记忆总结」任务配好模型（模型页 → API 提供方，不回退聊天 API）'); return; }
    if (!Array.isArray(chat) || !chat.length) return;

    const startIdx = startFloor - 1;
    const endIdx = endFloor - 1;
    const indexed = chat.map((m, i) => ({ m, i }))
        .filter(x => x.i >= startIdx && x.i <= endIdx && x.m && typeof x.m.mes === 'string' && x.m.mes.trim() && !isSysMsg(x.m));
    if (indexed.length < 2) { toastr.warning('该区间没有可总结的对话（至少需要两条非系统消息）'); return; }

    const groups = mode === 'per-round' ? groupIntoRounds(indexed) : [indexed];
    if (!groups.length) { toastr.warning('该区间没有可总结的对话'); return; }

    const keyBefore = currentDataKey();
    const stBefore = settings;
    isSummarizing = true;
    let added = 0;
    try {
        for (const g of groups) {
            if (currentDataKey() !== keyBefore || settings !== stBefore) { toastr.warning('总结期间切换了聊天/角色，已停止'); break; }
            const lastMsg = g[g.length - 1].m;
            const lastCharMsg = ([...g].reverse().find(x => !x.m.is_user) || {}).m;
            const lastUserMsg = ([...g].reverse().find(x => x.m.is_user) || {}).m;
            if (!lastCharMsg || !lastUserMsg) continue;
            const maxLen = settings.summaryTranscriptMax || SUMMARY_TRANSCRIPT_MAX;
            const winBudget = resolveTokenBudget(settings.tokenBudget, getTaskModelContext('memory_summary'));
            const win = buildSummaryWindowBudgeted(g, winBudget.input, maxLen);
            const { systemPrompt, prompt } = buildSummaryPrompt(win.transcript, lastUserMsg.name || '用户', charNamesOf(g, lastCharMsg), settings.storyTime);
            let raw;
            try {
                raw = await callTaskWithFallback('memory_summary', { prompt, systemPrompt });
            } catch (e) {
                console.warn('[Serendipity] 手动区间总结第 ' + (g[0].i + 1) + '~' + (g[g.length - 1].i + 1) + ' 楼失败：', e);
                toastr.warning('总结第 ' + (g[0].i + 1) + '~' + (g[g.length - 1].i + 1) + ' 楼失败：' + safeErrorText(e) + '（已跳过，可重试）');
                continue;
            }
            if (currentDataKey() !== keyBefore || settings !== stBefore) break;
            const result = String(raw || '').replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '');
            if (!result.trim()) {
                toastr.warning('第 ' + (g[0].i + 1) + '~' + (g[g.length - 1].i + 1) + ' 楼总结返回空内容，已跳过');
                continue;
            }
            const lastIdx = g[g.length - 1].i;
            const sigBefore = messageSig(lastMsg);
            const srcSig = contentSignature(lastMsg.mes);
            const newStoryTime = extractStoryTime(result) || settings.storyTime;
            const axis = alignDayToDate(extractTimeAxis(result), extractStoryTime(result));
            // 结构化行已单独存（此处只把正文存进记忆，保持正文干净）
            const memoryText = result.trim().replace(/【时间轴】[^\n]*\n?/, '').replace(/【世界状态】[^\n]*\n?/, '').replace(/【关系变化】[^\n]*\n?/, '').replace(/【人物档案】[^\n]*\n?/, '').replace(/【剧情线】[^\n]*\n?/, '').replace(/【纪念日】[^\n]*\n?/, '').replace(/【别名】[^\n]*\n?/, '').replace(/【对话归属】[^\n]*\n?/, '').trim();
            if (!memoryText) continue;
            settings.summaryVersion = (settings.summaryVersion || 0) + 1;
            const meta = summaryMeta(g, result, 'memory_summary');
            const importance = extractImportance(result);
            const memDay = (axis && axis.day != null) ? axis.day : settings.storyDay;
            const memLoc = (axis && axis.location) || '';
            const memPeriod = (axis && axis.period) || '';
            settings.permanentMemories.push({
                id: uid(), time: Date.now(), src: sigBefore, srcIdx: lastIdx, srcSig,
                storyTime: newStoryTime, storyDay: memDay, storyPeriod: memPeriod, storyLocation: memLoc,
                importance, entityRef: inferMemoryEntity(memoryText), text: memoryText, speakers: extractAttribution(result),
                day: memDay, period: memPeriod, location: memLoc, event: memoryText,
                clothing: extractClothing(result), items: extractItems(result),
                isMajorEvent: importance === 'S', anniversary: extractAnniversary(result), tier: 'permanent',
                sourceMessageKeys: meta.sourceMessageKeys, sourceSignature: meta.sourceSignature,
                summaryVersion: settings.summaryVersion, modelId: meta.modelId,
                inputTokenCount: meta.inputTokenCount, outputTokenCount: meta.outputTokenCount,
                status: 'committed', characterId: currentCharKey(), chatId: currentChatId(), createdAt: Date.now(),
            });
            added++;
        }
        saveSettings();
        promoteMemories(); // 板块B 已废弃：永久记忆只叠加不合并
        updatePromptInjection();
        renderMemories();
        renderTimeAxis();
        if (added) {
            toastr.success('已把 ' + added + ' 条记忆注入记忆面板');
        } else {
            toastr.info('本次没有新增记忆');
        }
    } finally {
        isSummarizing = false;
    }
}

// ---------------- 压缩聊天历史（手动按钮：超长聊天救急） ----------------
const COMPRESS_CHUNK_MAX = 12000; // 单次总结输入的最大字符数（太小段数多、太大会触发中转超长断连，取折中）
const COMPRESS_CONCURRENCY = 4;   // 并行总结的并发数（串行太慢，并行能显著缩短压缩时间）
const COMPRESS_REDUCE_BATCH = 6;  // 合并摘要时每批最多合并几段（控制合并输入的字符数，避免又超长）
const COMPRESS_KEEP_DEFAULT = 20; // 压缩时默认保留最近多少条消息

// 把一组消息拼成可读对话文本，切成多段（太长时 map-reduce 分段总结）。
// chunkMaxTokens>0 时按 token 预算分段；否则退回按 chunkMax 字符分段（旧行为）。
function buildCompressTranscript(items, chunkMax, chunkMaxTokens) {
    const tokMode = chunkMaxTokens > 0;
    const cap = tokMode ? chunkMaxTokens : Math.max(1, Math.floor(Number(chunkMax) || 1));
    const chunks = [];
    let cur = [];
    let used = 0;
    const flush = () => { if (cur.length) { chunks.push(cur.join('\n\n')); cur = []; used = 0; } };
    const costOf = (line) => tokMode ? countTokens(line).tokens + TOKEN_EST.overheadPerMessage : line.length;
    for (const it of items) {
        const m = it && it.m;
        if (!m || typeof m.mes !== 'string') continue;
        const label = isSysMsg(m) ? '系统' : (m.name || (m.is_user ? '用户' : '角色'));
        const head = '【第' + ((it.i != null ? it.i : 0) + 1) + '楼】' + label + '：';
        const text = cleanForSummary(m.mes);
        if (!text) continue; // 清洗后什么都没剩（纯状态栏的消息），不发给摘要模型
        const bodyCap = Math.max(1, cap - countTokens(head).tokens - (tokMode ? TOKEN_EST.overheadPerMessage : 0));
        const line = head + (tokMode ? truncateTextToTokens(text, bodyCap) : (text.length > bodyCap ? text.slice(0, bodyCap) : text));
        const cost = costOf(line);
        if (cur.length && used + cost > cap) flush();
        cur.push(line);
        used += cost;
    }
    flush();
    return chunks;
}

// 调一次总结模型：把一段文本详细总结成剧情摘要（输入可能是原始对话，也可能是若干段已总结的摘要）
async function compressChunk(text) {
    const systemPrompt = [
        '你是剧情记录助手。请把下面已经发生过的故事内容（可能是原始对话，也可能是若干段已总结的摘要），详细总结成一段连贯、完整的剧情摘要，越详细越好。',
        '要求：',
        '1. 只输出摘要正文本身，不要任何解释、客套、序号或标记。',
        '2. 尽量详细完整：保留关键事件、对话要点、人物动作与情绪、关系变化、约定/承诺、伏笔、物品/地点/衣着等细节，不要省略重要信息。',
        '3. 只压缩掉寒暄、日常琐事、明显重复的内容（其余有剧情意义的信息都保留）。',
        '4. 用中文、第三人称叙述，按时间先后顺序；若输入本身是摘要，请合并成一段完整、不重复、时间线连贯的详细摘要。',
    ].join('\n');
    const raw = await callTaskWithFallback('incremental_digest', { prompt: text, systemPrompt });
    const out = String(raw || '').replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '').trim();
    if (!out) throw new Error('压缩总结返回空内容');
    return out;
}

// 总结调用带重试：中转断连（Load failed）或限流（429）时多等一会再重试，不轻易放弃
async function compressChunkRetry(text) {
    let lastErr;
    for (let attempt = 1; attempt <= 5; attempt++) {
        try {
            return await compressChunk(text);
        } catch (e) {
            lastErr = e;
            const msg = String(e && e.message ? e.message : e);
            const rateLimited = /429|rate.?limit|rate_limit_exceeded|频繁|过于频繁/i.test(msg);
            console.warn('[Serendipity] 压缩分段第 ' + attempt + ' 次失败' + (rateLimited ? '（限流）' : '') + '：', e);
            if (attempt < 5) {
                // 限流时多等一会（中转常见 15 次/分钟 → 约 7~10 秒后重试；普通断连短一点）
                const delay = rateLimited ? 8000 * attempt : 1500 * attempt;
                await new Promise(r => setTimeout(r, delay));
            }
        }
    }
    throw lastErr;
}

// 有限并发跑一批任务，结果顺序与 tasks 一致
async function runCompressPool(tasks, concurrency) {
    const results = new Array(tasks.length);
    let idx = 0;
    async function worker() {
        while (true) {
            const i = idx++;
            if (i >= tasks.length) break;
            results[i] = await tasks[i]();
        }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, () => worker()));
    return results;
}

// 生成剧情摘要：把旧楼层分段总结成一段详细区间摘要，追加进 charHistory（正文不隐藏、不归档、不写世界书）。
// 距上次区间总结以来、尚未被总结的旧「楼层」数（一层 = 用户+角色一轮，开场白并进第一轮；不含第0条开场白、不含系统消息）
function pendingCompressCount() {
    if (!Array.isArray(chat) || !chat.length) return 0;
    const keep = Math.max(2, Math.min(200, Math.floor(Number(settings.compressKeep) || COMPRESS_KEEP_DEFAULT)));
    const oldCount = chat.length - keep;
    if (oldCount < 2) return 0;
    let compressStart = 1;
    const lastKey = settings.lastCompressToKey;
    if (typeof lastKey === 'string' && lastKey) {
        for (let i = oldCount - 1; i >= 1; i--) {
            if (messageSig(chat[i]) === lastKey) { compressStart = i + 1; break; }
        }
    }
    const indexed = chat.slice(compressStart, oldCount).map((m, i) => ({ m, i: i + compressStart }))
        .filter(x => x.m && typeof x.m.mes === 'string' && x.m.mes.trim() && !isSysMsg(x.m));
    return groupIntoRounds(indexed).length;
}

// 每 N 层自动区间摘要：静默判断是否到了触发点，到了就生成一段详细区间摘要写进 char history（正文不隐藏）
function maybeAutoCompress() {
    if (!settings || settings.autoCompress === false) return;
    if (!taskConfigured('incremental_digest')) return; // 没配「摘要」模型就静默跳过，不打扰
    if (isCompressing || isSummarizing) return;        // 压缩/总结进行中，跳过本轮，下一轮再试
    const every = Math.max(10, Math.floor(Number(settings.autoCompressEvery) || 100));
    if (pendingCompressCount() < every) return;
    compressChatHistory();
}

async function compressChatHistory() {
    activateCharacter();
    if (isCompressing) { toastr.info('正在生成摘要，请稍候…'); return; }
    if (!taskConfigured('incremental_digest')) {
        toastr.warning('请先在「模型」页给「摘要」任务配好模型（生成摘要不回退到聊天 API）');
        return;
    }
    if (!Array.isArray(chat) || chat.length < 3) { toastr.warning('聊天消息太少，无需生成摘要'); return; }

    const keep = Math.max(2, Math.min(200, Math.floor(Number(settings.compressKeep) || COMPRESS_KEEP_DEFAULT)));
    const oldCount = chat.length - keep;
    if (oldCount < 2) { toastr.info('当前聊天还不长（不足 ' + (keep + 1) + ' 条），无需生成摘要'); return; }

    // 压缩游标：上次归档到的消息身份键之后才算「新消息」，二次压缩只归档新增对话，不从第1楼重来
    let compressStart = 1;
    const lastKey = settings.lastCompressToKey;
    if (typeof lastKey === 'string' && lastKey) {
        for (let i = oldCount - 1; i >= 1; i--) {
            if (messageSig(chat[i]) === lastKey) { compressStart = i + 1; break; }
        }
    }

    // 首楼开场白（第 0 条）永不纳入；占位/已隐藏的系统消息（is_system）也不纳入，只总结真正的旧对话
    const indexedOld = chat.slice(compressStart, oldCount).map((m, i) => ({ m, i: i + compressStart })).filter(x => x.m && typeof x.m.mes === 'string' && x.m.mes.trim() && !isSysMsg(x.m));
    if (indexedOld.length < 2) { toastr.info('没有足够的旧消息可总结（上次压缩后还没有新的对话）'); return; }

    isCompressing = true;
    const batchId = uid(); // P08：本次压缩批次 ID，失败日志里带上，便于定位影响范围
    const compressionTx = { batchId, status: 'requesting', at: Date.now(), archiveId: '', fromKey: messageSig(indexedOld[0].m), toKey: messageSig(indexedOld[indexedOld.length - 1].m), count: indexedOld.length, error: '', retryable: true };
    recordCompressionTx(compressionTx);
    if (settings.compressionState) settings.compressionState.status = 'requesting';
    try {
        // map：把旧消息切成小段，并行总结；reduce：多段摘要分批合并成最终摘要
        // 带上原始楼层下标，摘要里能标出「第几楼」。有任务模型上下文时按 token 预算分段，否则按字符上限分段。
        const compBudget = resolveTokenBudget(settings.tokenBudget, getTaskModelContext('incremental_digest'));
        const chunks = buildCompressTranscript(indexedOld, COMPRESS_CHUNK_MAX, compBudget.maxChunk);
        toastr.info('开始生成摘要，共 ' + chunks.length + ' 段（并行处理，请稍候…）', undefined, { timeOut: 3000 });
        let done = 0;
        const parts = await runCompressPool(chunks.map((c) => async () => {
            const r = await compressChunkRetry(c);
            done++;
            if (done % 10 === 0 || done === chunks.length) {
                toastr.info('已总结 ' + done + '/' + chunks.length + ' 段…', undefined, { timeOut: 1500 });
            }
            return r;
        }), COMPRESS_CONCURRENCY);

        // 分批合并：多段摘要逐层并成一段，避免合并输入又超长
        let summaries = parts;
        while (summaries.length > 1) {
            const batches = [];
            for (let i = 0; i < summaries.length; i += COMPRESS_REDUCE_BATCH) {
                batches.push(summaries.slice(i, i + COMPRESS_REDUCE_BATCH).join('\n\n'));
            }
            toastr.info('正在合并摘要（' + summaries.length + ' 段 → ' + batches.length + ' 段）…', undefined, { timeOut: 3000 });
            summaries = await runCompressPool(batches.map((b) => () => compressChunkRetry(b)), COMPRESS_CONCURRENCY);
        }
        const summary = summaries[0];

        // 楼层范围（首楼编号从 1 起，跳过第 0 条开场白）：from/to 取本次实际总结的首尾楼层
        const from = indexedOld[0].i + 1;
        const to = indexedOld[indexedOld.length - 1].i + 1;

        // 滚动区间摘要：每 100 层追加一段详细摘要到 charHistory，正文不隐藏、不归档、不写世界书。
        // 模型每轮把 charHistory 当剧情历史读（见 updatePromptInjection 的 serendipity_char_history 注入）。
        settings.summaryVersion = (settings.summaryVersion || 0) + 1;
        settings.charHistory.push({
            id: uid(),
            at: Date.now(),
            from,
            to,
            day: settings.storyDay,
            text: summary,
            characterId: currentCharKey(),
            chatId: currentChatId(),
        });
        // 压缩游标：下次区间总结只处理这之后的新消息，不从第 1 楼重来；不动总结水位线（两者独立）
        settings.lastCompressToKey = messageSig(indexedOld[indexedOld.length - 1].m);
        try {
            await saveSettingsImmediate(); // 摘要必须先落盘成功，才推进压缩游标
        } catch (e) {
            throw new Error('摘要保存失败：' + safeErrorText(e));
        }
        settleCompressionTx(compressionTx, 'committed');

        updatePromptInjection();
        renderSummaryStatus();

        toastr.success('已把第 ' + from + '–' + to + ' 楼共 ' + indexedOld.length + ' 条总结为一段详细摘要，写入剧情历史（char history），正文保留');
        setTimeout(maybeRollupHistory, 0);
    } catch (e) {
        console.error('[Serendipity] 生成剧情摘要失败（阶段=压缩，batch=' + batchId + '，来源=第' + (indexedOld.length ? indexedOld[0].i + 1 : '?') + '–' + (indexedOld.length ? indexedOld[indexedOld.length - 1].i + 1 : '?') + '楼，可重试）：', e);
        settleCompressionTx(compressionTx, 'failed_retryable', safeErrorText(e));
        // 中途失败时内存里的 chat 可能已被改过（is_system 标记），重新从磁盘读回原样
        try { await reloadCurrentChat(); } catch (_) { /* 忽略 */ }
        toastr.error('生成摘要失败：' + safeErrorText(e) + '（旧消息未改动，可重试）');
    } finally {
        isCompressing = false;
    }
}

// 把一段剧情摘要写成一条世界书条目：关键词按需召回，不常驻、不删聊天正文
async function writeSummaryToWorldBook(summary, from, to) {
    const worldName = getSelectedWorldBook();
    if (!worldName) return ''; // 没选世界书就跳过，只存面板归档
    const data = await loadWorldInfo(worldName);
    if (!data || typeof data !== 'object' || !data.entries) {
        throw new Error('读取世界书「' + worldName + '」失败，可能已被删除，请重新选择');
    }
    const entry = createWorldInfoEntry(worldName, data);
    if (!entry) throw new Error('在世界书「' + worldName + '」中创建条目失败');
    const dateStr = new Date().toLocaleString();
    entry.comment = '[Serendipity] 前情摘要 第' + from + '–' + to + '楼 ' + dateStr;
    entry.content = '【前情摘要 · 第' + from + '–' + to + '楼 · ' + dateStr + '】以下事件是过去已经发生的剧情，不是当前正在发生；除非剧情明确说再次发生。\n' + summary;
    entry.key = memoryKeywords({ text: summary, entityRef: null, storyLocation: settings.storyLocation });
    entry.constant = false;   // 不常驻，靠关键词/语义按需召回
    entry.selective = false;  // 关键修复：设为 false，允许主关键词按需召回，避免因空 keysecondary 导致被 SillyTavern 永久跳过
    entry.keysecondary = [];
    const charFile = currentCharFileName();
    if (charFile) entry.characterFilter = { isExclude: false, names: [charFile], tags: [] };
    entry.vectorized = !!settings.archiveVectorized;
    entry.position = 0;
    entry.role = 0;
    await saveWorldInfo(worldName, data, true);
    return worldName;
}

// 把「剧情摘要归档」渲染成「摘要」页里的卡片列表（新→旧）。每条含摘要 + 可展开的原文全文（归档可回看）
function renderCompressResult() {
    const box = $('#st-serendipity .st-sd__compress-result');
    if (!box.length) return;
    const list = (settings && Array.isArray(settings.summaryArchive)) ? settings.summaryArchive.slice().reverse() : [];
    if (!list.length) { box.hide().html(''); return; }
    const html = list.map(s => {
        const head = '剧情摘要：第 ' + (s.from || '?') + '–' + (s.to || '?') + ' 楼 · ' + (s.at ? new Date(s.at).toLocaleString() : '');
        const reviewBadge = s.needsReview ? '<span class="st-sd__compress-review">⚠ 待核对</span>' : '';
        const rawText = String(s.raw || '').trim();
        const rawHtml = rawText
            ? '<details class="st-sd__compress-result-raw"><summary>查看原文（约 ' + (s.rawSize != null ? s.rawSize : rawText.length) + ' 字）</summary><pre>' + escapeHtml(rawText) + '</pre></details>'
            : '';
        return '<div class="st-sd__compress-result-item">' +
            '<div class="st-sd__compress-result-head">' + escapeHtml(head) + reviewBadge + '</div>' +
            '<div class="st-sd__compress-result-body">' + escapeHtml(String(s.text || '')) + '</div>' +
            rawHtml +
            '</div>';
    }).join('');
    box.show().html(html);
}

// ---------------- 记忆注入正文（防失忆） ----------------
// S 级记忆排最前并加醒目标记，A 级次之，B/未评级正常排后；让「不能忘」的内容始终压在最前面
function buildMemoryBlock() {
    const rank = v => (v === 'S' ? 0 : v === 'A' ? 1 : 2);
    const fmt = m => (m.importance === 'S' ? '⚠ 绝对不能忘：' + m.text : m.text);
    const mems = Array.isArray(settings.permanentMemories) ? settings.permanentMemories : [];
    // 字数预算：S > A > B(新→旧) 依次占用，放不下的较早记忆不注入（仍可通过语义召回/世界书按需找回）
    const cands = mems.map(m => ({ m, text: fmt(m) }));
    const order = [...cands].sort((a, b) => rank(a.m.importance) - rank(b.m.importance) || (b.m.time || 0) - (a.m.time || 0));
    const keep = [];
    let used = 0;
    for (const c of order) {
        if (used + c.text.length > MEMORY_INJECT_MAX && keep.length) continue;
        keep.push(c);
        used += c.text.length;
    }
    keep.sort((a, b) => rank(a.m.importance) - rank(b.m.importance) || (a.m.time || 0) - (b.m.time || 0));
    const parts = keep.map(c => c.text);
    const dropped = cands.length - keep.length;
    if (dropped > 0) parts.push('（另有 ' + dropped + ' 条较早的记忆因篇幅限制未注入）');
    return parts.join('\n\n');
}

// 剧情历史（char history）：把每 100 层的滚动区间摘要拼成一段，模型每轮当历史读（正文不隐藏、不入 char history）
const HIST_LEVEL_NAMES = ['段', '章', '卷', '部'];
const histLen = (x) => String((x && x.text) || '').length;
const histBudget = () => Math.max(1500, Math.min(60000, Math.floor(Number(settings.historyBudget) || 6000)));

// 区间摘要去重：被更大区间完整覆盖的条目（如单层补记被 100 层区间摘要覆盖）不再单独出现
function historySegments() {
    const list = (Array.isArray(settings.charHistory) ? settings.charHistory : []).filter(h => h && h.from != null && h.to != null && h.text);
    const bySpan = list.slice().sort((x, y) => (y.to - y.from) - (x.to - x.from));
    const keep = [];
    for (const e of bySpan) {
        if (keep.some(r => r.from <= e.from && r.to >= e.to && (r.to - r.from) > (e.to - e.from))) continue;
        keep.push(e);
    }
    return keep.sort((x, y) => x.from - y.from || x.to - y.to);
}
// 当前「最上层」表示：每个单元要么是没被合并的段，要么是没被更上层合并的章/卷
function historyUnits() {
    const chapters = Array.isArray(settings.charChapters) ? settings.charChapters : [];
    const covered = new Set();
    for (const c of chapters) for (const id of (c.srcIds || [])) covered.add(id);
    const units = [];
    for (const e of historySegments()) if (!covered.has(e.id)) units.push({ ...e, level: 0 });
    const spans = historySegments().filter(e => !e.floor);
    for (const c of chapters) if (!covered.has(c.id) && !spans.some(r => r.from <= c.from && r.to >= c.to)) units.push(c);
    return units.sort((x, y) => x.from - y.from || (y.level || 0) - (x.level || 0));
}
// 某层还没被合并的单元（level 0 = 段）
function uncoveredAt(level) {
    const chapters = Array.isArray(settings.charChapters) ? settings.charChapters : [];
    const covered = new Set();
    for (const c of chapters) for (const id of (c.srcIds || [])) covered.add(id);
    const pool = level === 0 ? historySegments() : chapters.filter(c => c.level === level);
    return pool.filter(u => !covered.has(u.id)).sort((x, y) => x.from - y.from);
}

const CHAR_HISTORY_FADE_DAYS = 30; // 久远剧情摘要超过多少天标记「模糊」

function buildCharHistoryBlock() {
    const notes = (Array.isArray(settings.charHistory) ? settings.charHistory : []).filter(h => h && h.from == null && h.to == null && h.text);
    const units = historyUnits();
    if (!notes.length && !units.length) return '';
    const nowDay = settings.storyDay;
    const fmt = (u) => {
        const lv = u.level || 0;
        const head = (lv ? '【第' + HIST_LEVEL_NAMES[lv] + '概要 · ' : '【') + '第 ' + u.from + '–' + u.to + ' 楼】';
        const day = u.day != null ? u.day : u.dayTo;
        const fade = nowDay != null && day != null && (nowDay - day) > CHAR_HISTORY_FADE_DAYS ? '（较久远的记忆，细节可能模糊，可慢慢想起）\n' : '';
        return head + '\n' + fade + u.text;
    };
    // 预算：补记永远保留；单元从最新往前放，放不下的最旧部分只留一行标记（细节仍在召回里）
    const budget = histBudget();
    let used = notes.reduce((n, h) => n + histLen(h) + 12, 0);
    const kept = [];
    let cutTo = null;
    for (let i = units.length - 1; i >= 0; i--) {
        const cost = histLen(units[i]) + 24;
        if (kept.length && used + cost > budget) { cutTo = units[i].to; break; }
        kept.unshift(units[i]);
        used += cost;
    }
    const parts = [];
    if (cutTo != null) parts.push('【第 1–' + cutTo + ' 楼】\n（更早的剧情已压缩，细节可能需要慢慢想起）');
    for (const u of kept) parts.push(fmt(u));
    for (const h of notes) parts.push('【手动补记】\n' + h.text);
    return parts.join('\n\n');
}

// ---------------- 剧情历史分层合并（段 → 章 → 卷 → 部） ----------------
// 最近的段原样保留（约占预算一半）；更早的段每 2–8 段合并成一章，章多了合并成卷，最多三层。原摘要不删。
let historyRolling = false;
function planRollup() {
    const budget = histBudget();
    const total = historyUnits().reduce((n, u) => n + histLen(u) + 24, 0);
    const over = total > budget * 0.95; // 超预算时放宽上层合并门槛，尽量不靠截断
    for (let level = 0; level <= 2; level++) {
        const pool = uncoveredAt(level);
        let older;
        if (level === 0) {
            let cum = 0, cut = pool.length;
            for (let i = pool.length - 1; i >= 0; i--) { cum += histLen(pool[i]); if (cum > budget * 0.45) break; cut = i; }
            older = pool.slice(0, cut);
            const chars = older.reduce((n, u) => n + histLen(u), 0);
            if (older.length < 2 || (older.length < 5 && chars < budget * 0.3)) continue;
        } else {
            older = pool.slice(0, Math.max(0, pool.length - (over ? 1 : 2)));
            if (older.length < 4 && !(over && older.length >= 2)) continue;
        }
        const group = [];
        let chars = 0;
        for (const u of older) {
            if (group.length >= 2 && (group.length >= 8 || chars + histLen(u) > 9000)) break;
            group.push(u); chars += histLen(u);
        }
        if (group.length >= 2) return { level: level + 1, items: group };
    }
    return null;
}
async function rollupText(items, level) {
    const name = HIST_LEVEL_NAMES[level];
    const systemPrompt = [
        '你是剧情记录助手。下面是按时间顺序排列的几段剧情摘要。请把它们合并成一' + name + '概要。',
        '要求：',
        '1. 只输出概要正文，不要标题、序号、解释。',
        '2. 必须保留：关键事件与转折、人物关系的变化、约定与承诺、未解决的伏笔、重要物品与地点、时间节点（第几天）。',
        '3. 去掉重复、寒暄和琐碎细节；用中文第三人称，按时间顺序，控制在 ' + ([0, 700, 800, 900][level] || 900) + ' 字以内。',
    ].join('\n');
    const prompt = items.map(u => '【第 ' + u.from + '–' + u.to + ' 楼】\n' + u.text).join('\n\n');
    let lastErr;
    for (let attempt = 1; attempt <= 3; attempt++) {
        try {
            const raw = await callTaskWithFallback('incremental_digest', { prompt, systemPrompt });
            const out = String(raw || '').replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '').trim();
            if (out) return out;
            throw new Error('合并返回空内容');
        } catch (e) { lastErr = e; await new Promise(r => setTimeout(r, 2000 * attempt)); }
    }
    throw lastErr;
}
async function maybeRollupHistory() {
    if (historyRolling || !settings || settings.historyRollup === false || !taskConfigured('incremental_digest')) return;
    if (isCompressing || isSummarizing) return;
    historyRolling = true;
    const st = settings;
    try {
        for (let guard = 0; guard < 12; guard++) {
            const plan = planRollup();
            if (!plan) break;
            const text = await rollupText(plan.items, plan.level);
            if (settings !== st) return; // 期间切换了聊天，丢弃
            const days = plan.items.map(u => (u.day != null ? u.day : u.dayTo)).filter(d => d != null);
            const startDays = plan.items.map(u => (u.day != null ? u.day : u.dayFrom)).filter(d => d != null);
            settings.charChapters.push({
                id: uid(), level: plan.level, at: Date.now(),
                from: plan.items[0].from, to: plan.items[plan.items.length - 1].to,
                dayFrom: startDays.length ? Math.min(...startDays) : null, dayTo: days.length ? Math.max(...days) : null,
                text, srcIds: plan.items.map(u => u.id),
            });
            await saveSettingsImmediate();
            toastr.info('剧情历史：第 ' + plan.items[0].from + '–' + plan.items[plan.items.length - 1].to + ' 楼已合并为一' + HIST_LEVEL_NAMES[plan.level]);
        }
    } catch (e) {
        console.warn('[Serendipity] 剧情历史合并失败（下次再试，注入仍受预算保护）：', e);
    } finally {
        historyRolling = false;
        if (settings === st) { updatePromptInjection(); renderSummaryStatus(); }
    }
}

// 情感线注入正文：当前关系（始终）+ 最近变化（限 5 条）+ 关键节点（每条线第一条），控制 token 不爆
function buildRelationshipBlock() {
    const lines = settings.relationshipLines.filter(l => !l.needsReview);
    if (!lines.length) return '';
    const parts = [];

    // 当前关系：始终注入
    const cur = lines.map(l => {
        let s = resolveEntityRef(l.a).display + ' → ' + resolveEntityRef(l.b).display + '：关系 ' + lineRelationText(l);
        if (l.current.affection) s += '，好感 ' + l.current.affection;
        if (l.current.attitude) s += '，态度 ' + l.current.attitude;
        return s;
    }).join('\n');
    parts.push('当前关系：\n' + cur);

    // 最近变化：所有线取最近 3 条，按天数降序后取前 5 条
    const recent = [];
    for (const l of lines) {
        for (const h of l.history.slice(-3)) {
            recent.push({
                day: h.day,
                text: resolveEntityRef(l.a).display + '→' + resolveEntityRef(l.b).display + '：' + (h.to ? '变为' + h.to : (h.change || '关系变化')) + (h.reason ? '，因为' + h.reason : ''),
            });
        }
    }
    recent.sort((x, y) => (y.day == null ? -1 : y.day) - (x.day == null ? -1 : x.day));
    const recentTop = recent.slice(0, 5);
    if (recentTop.length) {
        parts.push('最近关系变化：\n' + recentTop.map(r => (r.day != null ? '第' + r.day + '天 ' : '') + r.text).join('\n'));
    }

    // 关键节点：每条线的第一条（建立/首次变化）
    const nodes = lines.map(l => {
        const first = l.history[0];
        if (!first) return null;
        return resolveEntityRef(l.a).display + '→' + resolveEntityRef(l.b).display + '：' + (first.day != null ? '第' + first.day + '天 ' : '') + (first.to || first.change || '建立关系');
    }).filter(Boolean);
    if (nodes.length) {
        parts.push('关系关键节点：\n' + nodes.join('\n'));
    }

    return parts.join('\n\n');
}

// 剧情线注入正文块：只注入「进行中」的线（已结束/搁置不占 token），每条一行极简锚点
function buildStorylineBlock() {
    const lines = settings.storylines.filter(sl => sl && sl.title && sl.title.trim() && sl.status === '进行中' && !sl.needsReview);
    if (!lines.length) return '';
    const parts = lines.map((sl, i) => {
        let s = (i + 1) + '. [' + sl.kind + '] ' + sl.title;
        if (sl.goal) s += '（目标：' + sl.goal + '）';
        if (sl.summary) s += '｜进展：' + sl.summary;
        return s;
    });
    return parts.join('\n');
}

// 把记忆 + 禁止词注入正文 prompt（IN_PROMPT：进入系统提示，正文生成时会被模型读取）
function updatePromptInjection() {
    if (settings && Array.isArray(chat) && chat.length) scheduleHideSync();
    // 记忆底层规则注入（记忆开启时常驻，让模型遵守剧情时间/事件/人物/世界状态的连续性规则）
    sdSetPrompt(
        'serendipity_memory_rules',
        settings.memoryEnabled ? '[Serendipity 记忆底层规则]\n' + MEMORY_RULES : '',
        extension_prompt_types.IN_PROMPT,
        0,
    );

    // 剧情历史注入（char history）：每 100 层滚动区间摘要，模型每轮当历史读；正文不进这里
    const hist = settings.memoryEnabled ? buildCharHistoryBlock().trim() : '';
    sdSetPrompt(
        'serendipity_char_history',
        hist ? '[Serendipity 剧情历史]\n以下是此前剧情的区间摘要，请在后续生成中严格遵守并延续这些设定、人物、事件与承诺，避免遗忘或前后矛盾。\n\n' + hist : '',
        extension_prompt_types.IN_PROMPT,
        0,
    );
    // 永不遗忘：关键事实每轮必带，不参与压缩
    const pinned = settings.memoryEnabled ? buildPinnedBlock() : '';
    sdSetPrompt(
        'serendipity_pinned',
        pinned ? '[Serendipity 永不遗忘]\n以下是故事里无论过去多久都必须记住的事实，任何时候都不得遗忘、违背或改写：\n' + pinned : '',
        extension_prompt_types.IN_PROMPT,
        0,
    );
    // 旧「永久记忆」注入已废弃，显式清空，避免残留
    sdSetPrompt('serendipity_memory', '', extension_prompt_types.IN_PROMPT, 0);

    // 结构化时间轴注入（一行极简锚点，让模型知道当前第X天/年月日几时几分/地点，保持时间一致）
    const hasAxis = settings.storyDay != null || settings.storyTime || settings.storyLocation;
    const relLine = relationText();
    const axisLine = (hasAxis
        ? '当前剧情时间：第' + (settings.storyDay != null ? settings.storyDay : '?') + '天' + (settings.storyTime ? ' · ' + settings.storyTime : '') + (settings.storyLocation ? ' · ' + settings.storyLocation : '') + (settings.storyWeather ? ' · ' + settings.storyWeather : '')
        : '') + (relLine && hasAxis ? '\n当前关系：' + relLine + '（以是否明确表白为准，不因好感度改变）' : '');
    sdSetPrompt(
        'serendipity_time',
        axisLine ? '[Serendipity 当前时间]\n' + axisLine + '\n请在后续生成中与这个时间保持一致，不要随意跳转；若剧情需要推进时间，请自然推进。' : '',
        extension_prompt_types.IN_PROMPT,
        0,
    );

    // 世界状态注入（列表格式，模型每轮读取并遵守）
    const worldLines = settings.worldState.length ? worldStateLines(worldStateByCat()) : '';
    sdSetPrompt(
        'serendipity_world',
        worldLines ? '[Serendipity 世界状态]\n' + worldLines + '\n请记住并在后续生成中遵守这些世界状态（物品/日程），剧情产生新变化时自然更新。' : '',
        extension_prompt_types.IN_PROMPT,
        0,
    );

    // 人物档案注入：姓名/身份域/年龄/简介（有数据才注入）
    const npcLines = settings.entities.length ? npcText() : '';
    sdSetPrompt(
        'serendipity_npcs',
        npcLines ? '[Serendipity 人物档案]\n以下是登场角色的实体档案（姓名/身份域/年龄/简介，以及需要牢记的目标/秘密/承诺）。同名角色按「世界·时间线·身份」区分，不要因姓名相同而合并。\n' + npcLines : '',
        extension_prompt_types.IN_PROMPT,
        0,
    );

    // 情感线注入：当前关系 + 最近变化 + 关键节点（有数据才注入）
    const relBlock = settings.memoryEnabled ? buildRelationshipBlock().trim() : '';
    sdSetPrompt(
        'serendipity_relationship',
        relBlock ? '[Serendipity 情感线]\n以下是人物之间的关系轨迹（当前关系 + 最近变化 + 关键节点）。请保持关系连续、不要倒退或遗忘；历史关系只追加不改写，只有剧情明确发生分手/决裂/失忆/关系重建等时才记录新的变化。\n\n' + relBlock : '',
        extension_prompt_types.IN_PROMPT,
        0,
    );

    // 剧情线注入：只注入「进行中」的线（已结束/搁置不占 token），让模型持续推进主线/支线目标
    const storylineBlock = (settings.memoryEnabled && settings.storylineEnabled !== false) ? buildStorylineBlock().trim() : '';
    sdSetPrompt(
        'serendipity_storylines',
        storylineBlock ? '[Serendipity 剧情线]\n以下是当前进行中的剧情线（类型/目标/进展）。请在后续生成中持续推进这些线的目标、不要遗忘或跑偏；某条线剧情明确完结或暂时搁置时，请在总结里把它的状态写成「已结束」或「搁置」。\n\n' + storylineBlock : '',
        extension_prompt_types.IN_PROMPT,
        0,
    );

    // 伏笔注入（可选，默认关闭）：把未完成的伏笔/未完成事项紧凑提醒模型，避免遗忘或提前说破
    const openFores = settings.injectForeshadows ? settings.foreshadows.filter(f => f && f.status !== '已回收' && f.title && f.title.trim()) : [];
    sdSetPrompt(
        'serendipity_foreshadow',
        openFores.length ? '[Serendipity 未完成伏笔]\n以下伏笔/未完成事项尚未回收，请在剧情中记住它们、不要遗忘，也不要提前揭晓；时机成熟时自然回收：\n' + openFores.map((f, i) => (i + 1) + '. [' + f.status + '] ' + f.title).join('\n') : '',
        extension_prompt_types.IN_PROMPT,
        0,
    );

    // 一致性检查结果注入（默认开）：把已发现的冲突/矛盾压成紧凑提醒，让模型在后续生成中避免重复犯错——验证层闭环
    const openChecks = settings.injectChecks ? settings.checks.filter(c => c && c.text && c.text.trim()) : [];
    sdSetPrompt(
        'serendipity_checks',
        openChecks.length ? '[Serendipity 一致性提醒]\n以下是此前剧情中已发现、尚未解决的矛盾/冲突。请在后续生成中保持剧情一致、避免再犯同样的错——不要改写已经发生的历史，只需今后不再自相矛盾：\n' + openChecks.slice(-5).map((c, i) => (i + 1) + '. [' + (CHECK_TYPE_LABELS[c.type] || '其他') + '] ' + c.text).join('\n') : '',
        extension_prompt_types.IN_PROMPT,
        0,
    );

    // 禁止词注入（同样放最顶端，确保模型生成时绝不输出这些词）
    const censorActive = censorOn() && blockedWordList().length > 0;
    sdSetPrompt(
        'serendipity_censor',
        censorActive ? '[Serendipity 禁止词（绝对不得出现）]\n以下词眼在任何情况下都绝对不要出现在你的回复中：' + blockedWordList().join('、') : '',
        extension_prompt_types.BEFORE_PROMPT,
        0,
    );

    // 指令注入（无数量限制，只注入已开启的指令，每轮生成都读取）
    // 放在 BEFORE_PROMPT（prompt 最顶端、角色描述之前），确保模型把指令当作最高优先级指令严格遵守，
    // 而不是像 IN_PROMPT 那样被埋在剧情里被角色设定/聊天记录盖过去。
    const enabledInstr = instructionList().filter(it => it && it.enabled && typeof it.text === 'string' && it.text.trim());
    sdSetPrompt(
        'serendipity_instructions',
        enabledInstr.length ? '[Serendipity 指令（必须严格遵守）]\n以下是你必须严格遵守的用户指令，优先级高于一切剧情、角色设定与历史对话，每轮回复都必须逐条执行：\n' + enabledInstr.map((it, i) => (i + 1) + '. ' + it.text).join('\n') : '',
        extension_prompt_types.BEFORE_PROMPT,
        0,
    );

    // 语义召回注入：开启时按需（防抖）同步索引，召回块本身由 GENERATION_ENDED 更新，不在这里清空；关闭时清空
    if (settings.semanticRecall && settings.semanticRecall.enabled) {
        scheduleSemanticSync();
    } else {
        sdSetPrompt('serendipity_semantic_recall', '', extension_prompt_types.IN_PROMPT, 0);
    }
}

// ---------------- 世界书自动注入 ----------------
// 用户自己选要注入的世界书名（存于每角色设置里，不一定用角色绑定的那本）
function getSelectedWorldBook() {
    return typeof settings.worldBook === 'string' ? settings.worldBook.trim() : '';
}

// 判断这本世界书当前是否已「激活」（设为全局世界书，或绑定为当前角色的主要世界书）。
// 只有激活的世界书，酒馆才会把里面的条目拼进发给模型的 prompt，否则模型读不到。
// 当前角色的酒馆「文件名」标识（头像文件名去扩展名，酒馆世界书的角色过滤、附加世界书都用它）；群聊/无角色返回 ''
function currentCharFileName() {
    const ch = (this_chid !== undefined && characters) ? characters[this_chid] : null;
    return (ch && typeof ch.avatar === 'string') ? ch.avatar.replace(/\.[^/.]+$/, '') : '';
}

function isWorldBookActive(name) {
    if (!name) return false;
    // 全局世界书
    if (Array.isArray(selected_world_info) && selected_world_info.includes(name)) return true;
    // 当前聊天绑定的世界书
    if (chat_metadata && chat_metadata.world_info === name) return true;
    // 当前人设绑定的世界书
    if (power_user && power_user.persona_description_lorebook === name) return true;
    if (this_chid !== undefined && characters && characters[this_chid]) {
        // 角色主要世界书
        const w = characters[this_chid].data?.extensions?.world;
        if (typeof w === 'string' && w === name) return true;
        // 角色附加世界书
        const fileName = currentCharFileName();
        const extra = world_info && Array.isArray(world_info.charLore) ? world_info.charLore.find(e => e && e.name === fileName) : null;
        if (extra && Array.isArray(extra.extraBooks) && extra.extraBooks.includes(name)) return true;
    }
    return false;
}

// 每条长期记忆的关键词：正文里出现过的实体名 + 关联实体 + 地点；都没有时兜底用当前角色名，保证能被召回
function memoryKeywords(m) {
    const keys = new Set();
    const text = String(m.text || '');
    if (m.entityRef) {
        const e = (settings.entities || []).find(x => x && x.id === m.entityRef);
        if (e && e.name && e.name.trim().length >= 2) keys.add(e.name.trim());
    }
    for (const e of (settings.entities || [])) {
        if (e && e.name && e.name.trim().length >= 2 && text.includes(e.name)) keys.add(e.name.trim());
    }
    const loc = (m.storyLocation || '').trim();
    if (loc.length >= 2 && !/^(这里|那里|某处|室内|室外|原地|当地)$/.test(loc)) keys.add(loc);
    const cn = currentCharName();
    if (cn && cn.trim().length >= 2) keys.add(cn.trim());
    const arr = [...keys].filter(k => typeof k === 'string' && k.trim());
    return arr.length ? arr.slice(0, 10) : (cn ? [cn.trim()] : ['记忆']);
}

// 条目内容 = 原文 + 时间前缀，召回后模型能知道这是哪天的事
function memoryEntryContent(m) {
    const day = memDayLabel(m);
    const time = m.storyTime || '';
    const when = [day, time, m.storyLocation || ''].filter(Boolean).join(' · ');
    if (!when) return m.text;
    return '【历史记录 · ' + when + '】（以下事件发生在这个时间，属于过去，不是当前正在发生；除非剧情明确说再次发生）\n' + m.text;
}

// 条目标题：重要度 + 短摘要，便于在世界书里一眼辨认
function memoryEntryComment(m) {
    const snippet = String(m.text || '').replace(/\s+/g, ' ').trim().slice(0, 30);
    const imp = (m.importance === 'S' || m.importance === 'A') ? ('[' + m.importance + '] ') : '';
    const d = memDayLabel(m);
    return '[Serendipity] ' + imp + (d ? d + ' ' : '') + snippet;
}

// 把长期记忆归档到用户选择的世界书：每条长期记忆单独写成一条带关键词的条目，
// 让酒馆按关键词按需召回原文（而不是合并成一条常驻条目每轮全量注入），归档后清空长期记忆
async function injectToWorldBook() {
    if (isInjecting) return; // 上一次注入还没结束，忽略重复点击
    isInjecting = true;
    toastr.info('正在归档长期记忆到世界书…', undefined, { timeOut: 1500 });
    try {
        activateCharacter();
        const worldName = getSelectedWorldBook();
        if (!worldName) {
            toastr.warning('请先在上方选择一个世界书');
            return;
        }
        // 归档来源：剧情历史（各段 + 手动补记）+ 分层概要 + 日记
        const sources = [];
        for (const h of (settings.charHistory || [])) if (h && h.text) {
            const manual = h.from == null && h.to == null;
            sources.push({ title: manual ? '手动补记 · ' + h.text.slice(0, 16) : '剧情历史 第' + h.from + '–' + h.to + '楼', text: h.text, day: h.day });
        }
        for (const c of (settings.charChapters || [])) if (c && c.text) sources.push({ title: '剧情概要·' + (HIST_LEVEL_NAMES[c.level] || '章') + ' 第' + c.from + '–' + c.to + '楼', text: c.text, day: c.dayTo });
        for (const d of (settings.diary || [])) if (d && d.text) sources.push({ title: '日记 第' + d.day + '天', text: d.text, day: d.day });
        if (!sources.length) {
            toastr.warning('当前还没有剧情历史或日记，先跑一段剧情再归档');
            return;
        }
        const data = await loadWorldInfo(worldName);
        if (!data || typeof data !== 'object' || !data.entries) {
            toastr.error('读取世界书「' + worldName + '」失败，可能已被删除，请重新选择');
            return;
        }
        // 自动兼容修复：若世界书中已有 Serendipity 归档条目曾被误标为 selective=true，一并修复为 false
        if (data && data.entries) {
            for (const uid of Object.keys(data.entries)) {
                const item = data.entries[uid];
                if (item && typeof item.comment === 'string' && item.comment.startsWith('[Serendipity]') && item.selective) {
                    item.selective = false;
                    item.keysecondary = Array.isArray(item.keysecondary) ? item.keysecondary : [];
                }
            }
        }
        const charFile = currentCharFileName();
        const existing = new Set(Object.values(data.entries).map(it => it && it.comment).filter(Boolean));
        let written = 0, skipped = 0;
        for (const src of sources) {
            const comment = '[Serendipity] ' + src.title;
            if (existing.has(comment)) { skipped++; continue; } // 已归档过，反复点击不重复写
            const entry = createWorldInfoEntry(worldName, data);
            if (!entry) continue;
            existing.add(comment);
            entry.comment = comment;
            entry.content = (src.day != null ? '【第' + src.day + '天】' : '') + src.text;
            entry.key = memoryKeywords({ text: src.text, entityRef: '', storyLocation: '' }); // 关键词：正文里出现的人物/地点
            entry.constant = false;               // 不常驻，靠关键词触发按需召回
            entry.selective = false;              // 关键修复：设为 false 允许主关键词按需召回
            entry.keysecondary = [];
            // 绑定当前角色：酒馆的过滤字段是 characterFilter.names，值为头像文件名去扩展名；群聊/无角色时不设过滤
            if (charFile) entry.characterFilter = { isExclude: false, names: [charFile], tags: [] };
            entry.vectorized = !!settings.archiveVectorized; // 语义召回：标 true 交给酒馆向量存储按语义召回（需 ST 向量存储已启用并配好 embedding 源）
            entry.position = 0;                   // 注入位置：角色设定之前（召回时作为权威背景）
            entry.role = 0;                       // 系统角色
            written++;
        }
        if (!written) {
            if (skipped) toastr.info('没有新内容需要归档（' + skipped + ' 条已在世界书里）');
            else toastr.error('在世界书中创建条目失败');
            return;
        }
        await saveWorldInfo(worldName, data, true);
        settings.archivedWorldBook = worldName; // 记录归档目标，用于「未激活」常驻黄条提醒
        // 板块B：永久记忆归档后不清空（永久=只叠加、不删除），世界书是它的外部副本，供酒馆关键词/向量按需召回
        saveSettings();
        updatePromptInjection();
        renderMemories();
        if (isWorldBookActive(worldName)) {
            toastr.success('已归档 ' + written + ' 条剧情历史 / 日记到世界书「' + worldName + '」' + (skipped ? '（' + skipped + ' 条已存在，跳过）' : ''));
        } else {
            toastr.warning('已归档 ' + written + ' 条剧情历史 / 日记到世界书「' + worldName + '」，但这本世界书还没激活，模型暂时读不到。请到酒馆世界书界面把它设为全局世界书，或绑定到此角色。');
        }
    } catch (e) {
        console.error('[Serendipity] 注入世界书失败：', e);
        toastr.error('注入世界书失败' + (e && e.message ? '：' + e.message : ''));
    } finally {
        isInjecting = false;
    }
}

// 世界书下拉：列出全部世界书，让用户自己选要注入到哪一本
function filterWorldNames(names, query) {
    const terms = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return names;
    return names.filter(n => { const l = String(n).toLowerCase(); return terms.every(t => l.includes(t)); });
}

function renderWorldSelect() {
    const selectEl = $('#st-serendipity .st-sd__world-select');
    if (!selectEl.length) return;
    const names = Array.isArray(world_names) ? world_names : [];
    const current = getSelectedWorldBook();
    const query = String($('#st-serendipity .st-sd__world-search').val() || '').trim();
    const shown = filterWorldNames(names, query);
    // 已选中的那本即使不匹配也保留，避免搜索时悄悄改掉选择
    if (current && names.includes(current) && !shown.includes(current)) shown.unshift(current);
    let html = '<option value="">未选择世界书</option>';
    for (const n of shown) {
        const selected = n === current ? ' selected' : '';
        html += `<option value="${escapeHtml(n)}"${selected}>${escapeHtml(n)}</option>`;
    }
    if (query && !filterWorldNames(names, query).length) html += '<option value="" disabled>没有匹配的世界书</option>';
    selectEl.html(html);
    $('#st-serendipity .st-sd__world-search').attr('title', query ? ('匹配 ' + filterWorldNames(names, query).length + ' / ' + names.length + ' 本') : ('共 ' + names.length + ' 本世界书'));
}

// 板块B：永久记忆归档不再有「满 10 条」门槛，按钮保持常态、不再高亮
function updateInjectHint() {
    const btn = $('#st-serendipity .st-sd__inject-world');
    if (!btn.length) return;
    btn.removeClass('st-sd__inject-world--hint');
    btn.attr('title', '把永久记忆归档到世界书（外部副本，面板原文保留）');
}

// 世界书未激活的常驻黄条：归档过后若那本世界书一直没被激活，就一直在面板上提醒
function renderWorldAlert() {
    const el = $('#st-serendipity .st-sd__world-alert');
    if (!el.length) return;
    const name = settings.archivedWorldBook || '';
    if (name && !isWorldBookActive(name)) {
        el.text('世界书「' + name + '」里已归档了永久记忆，但它尚未激活，模型读不到。请到酒馆「世界书」界面把它设为全局世界书，或绑定到当前角色。');
        el.show();
    } else {
        el.hide();
    }
}

// ---------------- 记忆 UI ----------------
function memoryItemHtml(m, deletable, tier) {
    // 剧情档案式排版：第X天 / 年月日几时几分 / 地点 / 事件内容 / 记录时间
    const dayLabel = m.storyDay != null ? ('第 ' + m.storyDay + ' 天') : '';
    let timeLabel = m.storyTime ? escapeHtml(m.storyTime) : '';
    const locLabel = [m.storyLocation, m.storyPeriod].filter(Boolean).map(escapeHtml).join(' · ');
    const recLabel = escapeHtml(fmtTime(m.time));
    const hasStory = !!(dayLabel || timeLabel);
    if (!hasStory) timeLabel = recLabel; // 无剧情时间时回退显示记录时间
    const impBadge = m.importance === 'S' ? '<span class="st-sd__memory-imp st-sd__memory-imp--s">S·不能忘</span>'
        : m.importance === 'A' ? '<span class="st-sd__memory-imp st-sd__memory-imp--a">A·重要</span>' : '';
    const ent = settings.entities.find(e => e.id === m.entityRef);
    const entityBadge = ent ? `<span class="st-sd__memory-ent" title="关联角色">👤${escapeHtml(ent.name)}</span>` : '';
    // 附加徽标：重大事件★ / 纪念日🎂 / 衣着👗 / 物品🎒（悬浮标题带详情）
    const extraBadges = [];
    if (m.isMajorEvent) extraBadges.push('<span class="st-sd__memory-extra" title="重大事件">★重大</span>');
    if (m.anniversary && (m.anniversary.name || m.anniversary.reason)) {
        const why = [m.anniversary.name, m.anniversary.reason].filter(Boolean).join('：');
        extraBadges.push('<span class="st-sd__memory-extra" title="纪念日：' + escapeHtml(why) + '">🎂纪念日</span>');
    }
    if (m.clothing) extraBadges.push('<span class="st-sd__memory-extra" title="衣着：' + escapeHtml(m.clothing) + '">👗衣着</span>');
    if (Array.isArray(m.items) && m.items.length) {
        const itemTxt = m.items.map(it => {
            const nm = typeof it === 'string' ? it : (it && it.name);
            const used = it && typeof it === 'object' && it.used;
            return (nm ? String(nm).trim() : '') + (nm && used ? '（已使用）' : '');
        }).filter(Boolean).join('、');
        if (itemTxt) extraBadges.push('<span class="st-sd__memory-extra" title="物品：' + escapeHtml(itemTxt) + '">🎒物品 ' + m.items.length + '</span>');
    }
    const extraHtml = extraBadges.join('');
    const entOptions = '<option value=""' + (!m.entityRef ? ' selected' : '') + '>未关联角色</option>'
        + settings.entities.map(e => `<option value="${e.id}"${m.entityRef === e.id ? ' selected' : ''}>${escapeHtml(e.name + (entityDomain(e) ? '（' + entityDomain(e) + '）' : ''))}</option>`).join('');

    if (m.id === editingId) {
        // 编辑态：文本变为可编辑 textarea，操作区换成保存/取消
        return `<div class="st-sd__memory is-editing" data-id="${m.id}">
            <div class="st-sd__memory-head">
                <div class="st-sd__memory-meta">
                    ${dayLabel ? `<span class="st-sd__memory-day">${dayLabel}</span>` : ''}
                    ${timeLabel ? `<span class="st-sd__memory-clock">${timeLabel}</span>` : ''}
                    ${impBadge}
                    ${entityBadge}
                    ${extraHtml}
                </div>
                ${locLabel ? `<div class="st-sd__memory-loc">${locLabel}</div>` : ''}
                <span class="st-sd__memory-actions">
                    <button type="button" class="st-sd__memory-save" data-id="${m.id}" title="保存修改">保存</button>
                    <button type="button" class="st-sd__memory-cancel" title="放弃修改">取消</button>
                </span>
            </div>
            <select class="st-sd__memory-imp-select">
                <option value="S"${m.importance === 'S' ? ' selected' : ''}>S·不能忘</option>
                <option value="A"${m.importance === 'A' ? ' selected' : ''}>A·重要</option>
                <option value="B"${(!m.importance || m.importance === 'B') ? ' selected' : ''}>B·普通</option>
            </select>
            <select class="st-sd__memory-ent-select">${entOptions}</select>
            <textarea class="st-sd__memory-edit-text" spellcheck="false">${escapeHtml(m.text)}</textarea>
        </div>`;
    }

    const edit = `<button type="button" class="st-sd__memory-edit" data-id="${m.id}" data-tier="${tier}" title="修改此条记忆">编辑</button>`;
    const del = deletable
        ? `<button type="button" class="st-sd__memory-del" data-id="${m.id}" data-tier="${tier}" title="删除此条记忆">删除</button>`
        : '';
    return `<div class="st-sd__memory" data-id="${m.id}">
        <div class="st-sd__memory-head">
            <div class="st-sd__memory-meta">
                ${dayLabel ? `<span class="st-sd__memory-day">${dayLabel}</span>` : ''}
                ${timeLabel ? `<span class="st-sd__memory-clock">${timeLabel}</span>` : ''}
                ${impBadge}
                ${entityBadge}
                ${extraHtml}
            </div>
            ${locLabel ? `<div class="st-sd__memory-loc">${locLabel}</div>` : ''}
        </div>
        <pre class="st-sd__memory-text">${escapeHtml(m.text)}</pre>
        <div class="st-sd__memory-foot">
            ${hasStory ? `<span class="st-sd__memory-rec">记录于 ${recLabel}</span>` : ''}
            <span class="st-sd__memory-actions">${edit}${del}</span>
        </div>
    </div>`;
}

function renderStoryTime() {
    const el = $('#st-serendipity .st-sd__story-time');
    if (!el.length) return;

    // 编辑态：直接改锚点的 第X天 / 年月日周几几时几分 / 地点 / 时段
    if (storyEditing) {
        const d = settings.storyDay != null ? settings.storyDay : '';
        el.html(`<div class="st-sd__story-eyebrow">STORY TIME · 编辑</div>
            <div class="st-sd__story-edit-row">
                <label class="st-sd__story-day-label">第 <input type="number" class="st-sd__story-e-day" min="1" step="1" value="${d}"> 天</label>
                <input type="text" class="st-sd__story-e-time" placeholder="年月日 周几 几时几分" value="${escapeHtml(settings.storyTime || '')}" spellcheck="false">
            </div>
            <div class="st-sd__story-edit-row">
                <input type="text" class="st-sd__story-e-loc" placeholder="地点" value="${escapeHtml(settings.storyLocation || '')}" spellcheck="false">
                <input type="text" class="st-sd__story-e-period" placeholder="时段（可选）" value="${escapeHtml(settings.storyPeriod || '')}" spellcheck="false">
            </div>
            <div class="st-sd__story-edit-row">
                <input type="text" class="st-sd__story-e-weather" placeholder="天气" value="${escapeHtml(settings.storyWeather || '')}" spellcheck="false">
                <select class="st-sd__story-e-relstage">${RELATION_STAGES.map(x => '<option value="' + x + '"' + (((settings.userRelation || {}).stage || '未表白') === x ? ' selected' : '') + '>' + x + '</option>').join('')}</select>
                <input type="text" class="st-sd__story-e-rellabel" placeholder="称谓（如 朋友 / 恋人）" value="${escapeHtml((settings.userRelation || {}).label || '')}" spellcheck="false">
            </div>
            <div class="st-sd__story-edit-actions">
                <button type="button" class="st-sd__story-save">保存</button>
                <button type="button" class="st-sd__story-cancel">取消</button>
            </div>`);
        return;
    }

    const editBtn = '<button type="button" class="st-sd__story-edit" title="修改当前剧情时间锚点">EDIT · 编辑</button>';
    const day = settings.storyDay != null ? settings.storyDay : null;
    const time = settings.storyTime || '';
    const period = settings.storyPeriod || '';
    const eyebrow = '<div class="st-sd__story-eyebrow"><span>STORY TIME' + (day != null ? ' · DAY ' + String(day).padStart(3, '0') : '') + '</span>' + editBtn + '</div>';
    if (day == null && !time) {
        el.html(eyebrow + '<div class="st-sd__story-hero is-empty">尚未开始</div>' +
            '<div class="st-sd__story-meta"><span>等待首次总结，时间锚点会从这里自动推进</span></div>');
        return;
    }
    // 夜间时段画月亮，其余画太阳（纯线稿）
    const night = /夜|深夜|凌晨|傍晚|黄昏/.test(period + time);
    const icon = night
        ? '<svg class="st-sd__story-icon" viewBox="0 0 44 44" aria-hidden="true"><path d="M27 10a12 12 0 1 0 8 20 10 10 0 0 1-8-20z"/><path d="M33 12l1 2 2 1-2 1-1 2-1-2-2-1 2-1z"/><path d="M4 38h36" stroke-dasharray="2 3"/></svg>'
        : '<svg class="st-sd__story-icon" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="24" r="8"/><path d="M4 24h6M34 24h6M22 7v6M9.6 11.6l4.2 4.2M34.4 11.6l-4.2 4.2"/><path d="M4 36h36" stroke-dasharray="2 3"/></svg>';
    const hero = day != null
        ? '<strong>第 ' + day + ' 天</strong>'
        : '<strong class="is-text">' + escapeHtml(time) + '</strong>';
    const sub = day != null && time ? '<div class="st-sd__story-clock">' + escapeHtml(time) + '</div>' : '';
    const metaParts = [weekdayOf(time), settings.storyWeather, settings.storyLocation, period].filter(Boolean);
    const metaHtml = metaParts.length
        ? '<div class="st-sd__story-meta">' + metaParts.map(x => '<span>' + escapeHtml(x) + '</span>').join('') + '</div>'
        : '';
    const pj = settings.pendingJump;
    const jumpHtml = pj
        ? `<div class="st-sd__jump"><div class="st-sd__jump-text">待确认：时间想从第 ${pj.from} 天跳到第 ${pj.day} 天${pj.location ? '（' + escapeHtml(pj.location) + '）' : ''}，尚未生效</div>
            <div class="st-sd__jump-btns"><button class="st-sd__jump-ok">采用</button><button class="st-sd__jump-no">忽略</button></div></div>`
        : '';
    const rel = settings.userRelation || {};
    const relHtml = selected_group ? '' : '<div class="st-sd__story-rel is-' + (rel.stage === '已表白' ? 'yes' : rel.stage === '未表白' ? 'no' : 'other') + '"><b>关系</b><span>' + escapeHtml(relationText() || '未表白') + '</span>'
        + (rel.day != null && rel.stage !== '未表白' ? '<em>第 ' + rel.day + ' 天</em>' : '') + '<small>以是否表白为准</small></div>';
    el.html(eyebrow + icon + '<div class="st-sd__story-hero">' + hero + '</div>' + sub + metaHtml + relHtml + jumpHtml);
}

// 剧情历史区块（char history）：每 100 层一段详细摘要（新→旧）+ 手动补记（from/to 为空）
function charHistoryBlocks() {
    return (Array.isArray(settings.charHistory) ? settings.charHistory : []).slice().reverse();
}

// 按楼层（一层 = 用户+角色一轮，开场白并进第一轮）计算每层的总结状态：
// 已摘要 = 该层消息范围落在某段 char history 区间摘要里；未摘要 = 还没到 100 层或尚未总结。
function summaryFloors() {
    const out = [];
    if (!Array.isArray(chat)) return out;
    const indexed = chat.map((m, i) => ({ m, i })).filter(x => x.m && typeof x.m.mes === 'string' && x.m.mes.trim() && !isSysMsg(x.m));
    const rounds = groupIntoRounds(indexed);
    const blocks = (Array.isArray(settings.charHistory) ? settings.charHistory : []).filter(b => b.from != null && b.to != null);
    rounds.forEach((g, rIdx) => {
        const first = g[0].i;
        const last = g[g.length - 1].i;
        const exact = blocks.find(b => b.from === first + 1 && b.to === last + 1);
        const block = exact || blocks.find(b => (b.from - 1) <= last && first <= (b.to - 1));
        out.push({ index: rIdx, first, last, status: block ? 'done' : 'pending', blockId: block ? block.id : null, exact: !!exact });
    });
    return out;
}

// ---------------- 折叠 + 搜索（公共） ----------------
// 折叠状态按 key 记在内存里：整体重绘时不会全部弹回去；第一次出现的分组按 openDefault 决定开合
const sdFoldOpen = new Map();   // key -> true/false（用户最后一次的选择）
const sdFoldSeen = new Set();   // 出现过的 key
const sdSearchQ = {};           // 搜索框内容，重绘后保留
function sdFold(key, summaryInner, bodyHtml, openDefault) {
    if (!sdFoldSeen.has(key)) { sdFoldSeen.add(key); sdFoldOpen.set(key, !!openDefault); }
    const open = sdFoldOpen.get(key) ? ' open' : '';
    return '<details class="st-sd__fold2" data-fold="' + escapeHtml(key) + '"' + open + '>'
        + '<summary>' + summaryInner + '</summary><div class="st-sd__fold2-body">' + bodyHtml + '</div></details>';
}
function sdSearchBox(key, placeholder) {
    return '<input type="search" class="st-sd__search" data-search="' + key + '" value="' + escapeHtml(sdSearchQ[key] || '') + '" placeholder="' + escapeHtml(placeholder || '搜索…') + '" autocomplete="off" spellcheck="false">';
}
// 按搜索词隐藏不匹配的条目：scope 下的直接子元素
function sdApplySearch(root) {
    (root || document).querySelectorAll('#st-serendipity input.st-sd__search').forEach(inp => {
        const key = inp.getAttribute('data-search');
        const q = String(sdSearchQ[key] || '').trim().toLowerCase();
        const scope = (root || document).querySelector('#st-serendipity [data-scope="' + key + '"]');
        if (!scope) return;
        Array.from(scope.children).forEach(el => {
            el.style.display = (!q || el.textContent.toLowerCase().indexOf(q) >= 0) ? '' : 'none';
        });
    });
}
// 墨线风区块标题：「01 — 标题 ——— 右侧计数」
function sdSec(no, title, aside) {
    return '<div class="st-sd__sec"><b>' + escapeHtml(String(no)) + '</b><h3>' + escapeHtml(title) + '</h3><i></i>' +
        (aside != null && aside !== '' ? '<span>' + escapeHtml(String(aside)) + '</span>' : '') + '</div>';
}

// 剧情历史卡片：楼层范围 + 剧情天 + 摘要节选，点开看全文
function charHistoryCardHtml(b) {
    const manual = b.from == null && b.to == null;
    const range = manual ? '手动补记' : (b.from === b.to ? ('第 ' + b.from + ' 楼') : ('第 ' + (b.from != null ? b.from : '?') + '–' + (b.to != null ? b.to : '?') + ' 楼'));
    const day = b.day != null ? ('DAY ' + String(b.day).padStart(3, '0')) : '';
    const text = String(b.text || '');
    const excerpt = text.length > 90 ? text.slice(0, 90) + '……' : text;
    return '<button type="button" class="st-sd__hist-card" data-block="' + escapeHtml(String(b.id)) + '">' +
        '<span class="st-sd__hist-k"><span>' + escapeHtml(range) + '</span><span>' + escapeHtml(day) + '</span></span>' +
        '<span class="st-sd__hist-body">' + escapeHtml(excerpt) + '</span></button>';
}

let summaryHistoryExpanded = false;
const SUMMARY_HISTORY_PREVIEW = 6;

function renderPinned() {
    const list = $('#st-serendipity .st-sd__pin-list');
    if (!list.length || !settings) return;
    const pins = Array.isArray(settings.pinnedFacts) ? settings.pinnedFacts : [];
    $('#st-serendipity .st-sd__pin-count').text(pins.length + ' 条');
    if (!pins.length) { list.html('<div class="st-sd__floor-empty">还没有。总结时会自动挑出关键事实，也可以手动记下。</div>'); return; }
    list.html(pins.slice().reverse().map(p => '<div class="st-sd__pin" data-id="' + escapeHtml(String(p.id)) + '">'
        + '<span class="st-sd__pin-day">' + (p.day != null ? 'DAY ' + String(p.day).padStart(3, '0') : (p.manual ? 'MANUAL' : 'DAY ???')) + '</span>'
        + '<span class="st-sd__pin-text">' + escapeHtml(p.text) + '</span>'
        + '<button type="button" class="st-sd__pin-del" data-id="' + escapeHtml(String(p.id)) + '" title="移除" aria-label="移除"><svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1 1l8 8M9 1L1 9"/></svg></button></div>').join(''));
}

function renderSummaryStatus() {
    const el = $('#st-serendipity .st-sd__summary-status');
    if (!el.length) return;
    renderTrimState();
    renderPinned();
    renderLedger();
    const floors = summaryFloors();
    const blocks = charHistoryBlocks(); // 新→旧
    const doneCount = floors.filter(f => f.status === 'done').length;
    const pendingCount = floors.length - doneCount;
    const legend = (key, label, n) => '<span class="st-sd__legend is-' + key + '"><i></i>' + label + '<em>' + n + '</em></span>';
    const floorPill = (f) => {
        const tag = '#' + String(f.index).padStart(3, '0');
        return '<button type="button" class="st-sd__floor-pill is-' + f.status + '" data-floor="' + f.index + '" title="' + tag + ' · ' + (f.status === 'done' ? '已摘要' : '未摘要') + '（点击查看）">' + tag + '</button>';
    };
    let html = sdSec('01', '摘要状态', doneCount + ' / ' + floors.length);
    html += '<div class="st-sd__legend-row">' + legend('done', '已摘要', doneCount) + legend('pending', '未摘要', pendingCount) + '</div>';
    html += floors.length
        ? '<div class="st-sd__floor-grid">' + floors.map(floorPill).join('') + '</div>'
        : '<div class="st-sd__floor-empty">当前聊天还没有楼层。</div>';
    el.html(html);

    const hist = $('#st-serendipity .st-sd__summary-history');
    if (!hist.length) return;
    if (!blocks.length && !(Array.isArray(settings.charChapters) && settings.charChapters.length)) { hist.html(''); return; }
    let h = sdFold('hist', sdSec('02', '剧情历史', blocks.length + ' 段'),
        sdSearchBox('hist', '搜索剧情历史（关键词 / 楼层 / 天数）') + '<div class="st-sd__hist-list" data-scope="hist">' + blocks.map(charHistoryCardHtml).join('') + '</div>', false);
    const chapters = (Array.isArray(settings.charChapters) ? settings.charChapters : []).slice().sort((x, y) => (y.level - x.level) || (y.from - x.from));
    let chHtml = '';
    if (chapters.length) {
        chHtml = sdFold('chap', sdSec('03', '分层概要', chapters.length + ' 份'),
            sdSearchBox('chap', '搜索分层概要（关键词 / 楼层）') + '<div class="st-sd__hist-list" data-scope="chap">' + chapters.map(c => '<button type="button" class="st-sd__hist-card is-rollup" data-block="' + escapeHtml(String(c.id)) + '">'
                + '<span class="st-sd__hist-k"><span>第' + HIST_LEVEL_NAMES[c.level] + ' · 第 ' + c.from + '–' + c.to + ' 楼</span><span>' + (c.dayFrom != null ? 'DAY ' + String(c.dayFrom).padStart(3, '0') + '–' + String(c.dayTo != null ? c.dayTo : c.dayFrom).padStart(3, '0') : '') + '</span></span>'
                + '<span class="st-sd__hist-body">' + escapeHtml(c.text.length > 90 ? c.text.slice(0, 90) + '……' : c.text) + '</span></button>').join('') + '</div>', false);
    }
    h += chHtml;
    hist.html(h);
}

// 点击楼层胶囊：弹小窗显示该层所落的区间摘要（未摘要则提示）
function openFloorModal(floorIndex) {
    const overlay = $('#st-serendipity .st-sd__floor-overlay');
    if (!overlay.length) return;
    const f = summaryFloors().find(x => x.index === floorIndex);
    if (!f) return;
    const tag = '#' + String(f.index).padStart(3, '0');
    overlay.find('.st-sd__floor-modal-tag').text(tag);
    if (f.status === 'done' && f.blockId) {
        const b = (Array.isArray(settings.charHistory) ? settings.charHistory : []).find(x => x.id === f.blockId);
        overlay.find('.st-sd__floor-modal-status').attr('class', 'st-sd__floor-modal-status is-done').text('已摘要 · 第 ' + (b.from != null ? b.from : '?') + '–' + (b.to != null ? b.to : '?') + ' 楼');
        overlay.find('.st-sd__floor-modal-body').html(b && b.text ? '<pre class="st-sd__floor-summary">' + escapeHtml(b.text) + '</pre>' : '<div class="st-sd__floor-empty">该层暂无摘要。</div>');
    } else {
        overlay.find('.st-sd__floor-modal-status').attr('class', 'st-sd__floor-modal-status is-pending').text('未摘要');
        overlay.find('.st-sd__floor-modal-body').html('<div class="st-sd__floor-empty">这一层还没有摘要。</div>');
    }
    overlay.find('.st-sd__floor-modal-body').append('<div class="st-sd__floor-redo-row"><button type="button" class="st-sd__floor-redo" data-floor="' + f.index + '">' + (f.exact ? '重新生成这一层' : '补记这一层') + '</button>'
        + (f.status === 'done' && f.blockId ? ' <button type="button" class="st-sd__floor-edit" data-floor="' + f.index + '">手动编辑摘要</button>' : '') + '</div>');
    overlay.show();
}

// 点击区间摘要/手动补记胶囊：弹小窗显示该段内容
function openBlockModal(blockId) {
    const ch = (Array.isArray(settings.charChapters) ? settings.charChapters : []).find(x => x.id === blockId);
    if (ch) {
        const overlay = $('#st-serendipity .st-sd__floor-overlay');
        overlay.find('.st-sd__floor-modal-tag').text('第 ' + ch.from + '–' + ch.to + ' 楼');
        overlay.find('.st-sd__floor-modal-status').attr('class', 'st-sd__floor-modal-status is-done').text('第' + HIST_LEVEL_NAMES[ch.level] + '概要 · 合并 ' + (ch.srcIds || []).length + ' 份');
        overlay.find('.st-sd__floor-modal-body').html('<pre class="st-sd__floor-summary">' + escapeHtml(ch.text) + '</pre>');
        overlay.show();
        return;
    }
    const overlay = $('#st-serendipity .st-sd__floor-overlay');
    if (!overlay.length) return;
    const b = (Array.isArray(settings.charHistory) ? settings.charHistory : []).find(x => x.id === blockId);
    if (!b) return;
    const isManual = b.from == null && b.to == null;
    const tag = isManual ? '手动补记' : '第 ' + (b.from != null ? b.from : '?') + '–' + (b.to != null ? b.to : '?') + ' 楼';
    overlay.find('.st-sd__floor-modal-tag').text(tag);
    overlay.find('.st-sd__floor-modal-status').attr('class', 'st-sd__floor-modal-status is-done').text(isManual ? '手动补记' : '已摘要');
    overlay.find('.st-sd__floor-modal-body').html(b.text ? '<pre class="st-sd__floor-summary">' + escapeHtml(b.text) + '</pre>' : '<div class="st-sd__floor-empty">暂无内容。</div>');
    overlay.show();
}

// 下一个还没摘要的楼层（最早的空档），供「批量补记」逐层补
function nextUnsummarizedFloor() {
    return summaryFloors().find(f => f.status === 'pending') || null;
}

// 单层详细总结：调摘要 API（带重试），把一层剧情总结成一条详细摘要（不压缩、越详细越好）
async function summarizeFloorDetail(text) {
    const systemPrompt = [
        '你是剧情记录助手。请把下面这一段剧情（一轮对话）详细总结成一条记忆，越详细越好。',
        '要求：',
        '1. 只输出摘要正文本身，不要任何解释、客套、序号或标记。',
        '2. 尽量详细完整：保留关键事件、对话要点、人物动作与情绪、关系变化、约定/承诺、伏笔、物品/地点/衣着等细节，不要省略重要信息。',
        '3. 用中文、第三人称叙述，按时间先后顺序。',
    ].join('\n');
    let lastErr;
    for (let attempt = 1; attempt <= 5; attempt++) {
        try {
            const raw = await callTaskWithFallback('incremental_digest', { prompt: text, systemPrompt });
            const out = String(raw || '').replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '').trim();
            if (!out) throw new Error('单层总结返回空内容');
            return out;
        } catch (e) {
            lastErr = e;
            const msg = String(e && e.message ? e.message : e);
            const rateLimited = /429|rate.?limit|rate_limit_exceeded|频繁|过于频繁/i.test(msg);
            console.warn('[Serendipity] 单层总结第 ' + attempt + ' 次失败' + (rateLimited ? '（限流）' : '') + '：', e);
            if (attempt < 5) {
                const delay = rateLimited ? 8000 * attempt : 1500 * attempt;
                await new Promise(r => setTimeout(r, delay));
            }
        }
    }
    throw lastErr;
}

// 给一层写一条详细摘要（批量补记 / 每层自动 / 单层补记共用）。
// 记下来源消息的身份键和内容签名：这层被重说 / 删除 / 编辑后，对账会自动撤掉这条，再按新内容重写。
async function summarizeFloorEntry(floor) {
    const items = chat.map((m, i) => ({ m, i })).filter(x => x.m && typeof x.m.mes === 'string' && x.m.mes.trim() && !isSysMsg(x.m) && x.i >= floor.first && x.i <= floor.last);
    if (!items.length) return null;
    const st = settings;
    const lastMsg = chat[floor.last];
    const sigBefore = messageSig(lastMsg);
    const contentBefore = contentSignature(lastMsg && lastMsg.mes);
    const compBudget = resolveTokenBudget(settings.tokenBudget, getTaskModelContext('incremental_digest'));
    const chunks = buildCompressTranscript(items, COMPRESS_CHUNK_MAX, compBudget.maxChunk);
    let summary;
    if (chunks.length <= 1) summary = await summarizeFloorDetail(chunks[0] || '');
    else {
        const parts = await runCompressPool(chunks.map(c => () => summarizeFloorDetail(c)), COMPRESS_CONCURRENCY);
        summary = await summarizeFloorDetail(parts.join('\n\n'));
    }
    if (settings !== st) return null; // 期间切换了聊天
    const now = chat[floor.last];
    if (!now || messageSig(now) !== sigBefore || contentSignature(now.mes) !== contentBefore) return null; // 期间这层被重说 / 编辑，丢弃，按新内容再写
    const from = floor.first + 1, to = floor.last + 1;
    settings.charHistory = settings.charHistory.filter(h => !(h && h.from === from && h.to === to)); // 同一层只留最新一条
    const entry = { id: uid(), at: Date.now(), time: Date.now(), from, to, day: settings.storyDay, text: summary, floor: true, src: sigBefore, srcSig: contentBefore, srcIdx: floor.last, characterId: currentCharKey(), chatId: currentChatId() };
    settings.charHistory.push(entry);
    return entry;
}

// 每层自动摘要：每轮生成结束后，给最新完成的一层写摘要（先对账，重说过的层会先被撤掉再重写）
let floorAutoBusy = false;
async function maybeAutoFloorSummary() {
    if (floorAutoBusy || !settings || settings.autoFloorSummary === false || !settings.memoryEnabled) return;
    if (!taskConfigured('incremental_digest')) return;
    reconcileWithChat();
    const floors = summaryFloors();
    const f = floors[floors.length - 1];
    if (!f || f.exact) return;
    const last = chat[f.last];
    if (!last || last.is_user) return;
    floorAutoBusy = true;
    const st = settings;
    try {
        const e = await summarizeFloorEntry(f);
        if (e && settings === st) {
            await saveSettingsImmediate();
            updatePromptInjection();
            renderSummaryStatus();
            maybeRollupHistory();
        }
    } catch (err) {
        console.warn('[Serendipity] 本层自动摘要失败（下一轮再试）：', err);
    } finally {
        floorAutoBusy = false;
    }
}

// 单层补记 / 重新生成：只处理点开的这一层
async function summarizeOneFloor(floorIndex) {
    if (!taskConfigured('incremental_digest')) { toastr.warning('请先在「模型」页给「摘要」任务配好模型'); return; }
    const f = summaryFloors().find(x => x.index === floorIndex);
    if (!f) return;
    const btn = $('#st-serendipity .st-sd__floor-redo');
    btn.prop('disabled', true).text('正在生成…');
    try {
        const e = await summarizeFloorEntry(f);
        if (!e) { toastr.warning('这一层在生成期间被修改了，请再试一次'); return; }
        await saveSettingsImmediate();
        updatePromptInjection();
        renderSummaryStatus();
        toastr.success('#' + String(floorIndex).padStart(3, '0') + ' 已写好摘要');
        openFloorModal(floorIndex);
    } catch (err) {
        toastr.error('补记失败：' + safeErrorText(err));
    } finally {
        btn.prop('disabled', false);
    }
}

// 批量补记：把还没摘要的楼层逐层总结，一层一条详细摘要写进 char history（从最早空档开始直到全部补完）
async function summarizeAllFloors() {
    activateCharacter();
    if (isCompressing || isSummarizing) { toastr.info('正在生成摘要，请稍候…'); return; }
    if (!taskConfigured('incremental_digest')) { toastr.warning('请先在「模型」页给「摘要」任务配好模型'); return; }

    isCompressing = true;
    try {
        const compBudget = resolveTokenBudget(settings.tokenBudget, getTaskModelContext('incremental_digest'));
        let done = 0;
        while (true) {
            const floor = nextUnsummarizedFloor();
            if (!floor) break;
            const entry = await summarizeFloorEntry(floor);
            if (!entry) break; // 这层没内容，或生成期间被修改
            // 推进压缩游标到本层最后一条消息：自动区间摘要会跳过已补过的楼层，不重复总结
            const lastSig = messageSig(chat[floor.last]);
            if (lastSig && lastSig !== '||0') settings.lastCompressToKey = lastSig;
            await saveSettingsImmediate();
            done++;
            if (done % 5 === 0) {
                updatePromptInjection();
                renderSummaryStatus();
                toastr.info('已补记 ' + done + ' 层…', undefined, { timeOut: 2000 });
            }
        }
        updatePromptInjection();
        renderSummaryStatus();
        toastr.success(done ? ('已批量补记 ' + done + ' 层，一层一条详细摘要') : '所有楼层都已摘要，无需补记');
        setTimeout(maybeRollupHistory, 0);
    } catch (e) {
        console.error('[Serendipity] 批量补记失败：', e);
        toastr.error('批量补记中断（已完成的部分已保存）：' + safeErrorText(e));
    } finally {
        isCompressing = false;
        updatePromptInjection();
        renderSummaryStatus();
    }
}

// ---------------- 日记（跟随剧情时间） ----------------
function diaryEntries() {
    return (Array.isArray(settings.diary) ? settings.diary : []).slice().sort((a, b) => (a.day || 0) - (b.day || 0));
}

// 稳定的字符串哈希（FNV-1a）：书的宽高、地点初始位置都由它决定，重绘不跳
function sdHash(str) {
    let h = 2166136261;
    const t = String(str);
    for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
}
const SD_ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

// 线稿书架：按容器实际宽度出图（字号不随屏幕缩放），每本书 = 一天的日记；只描边、不填充
function buildDiaryShelfSvg(entries, width) {
    const W = Math.max(300, Math.round(width || 640));
    const side = 14, inner = 16, rowH = 128, top = 16, gap = 5, ornament = 46;
    const books = entries.map(e => {
        const h = sdHash(e.id || e.day);
        return { e, w: 24 + (h % 4) * 3, h: 72 + ((h >>> 3) % 5) * 7 };
    });
    // 按宽度把书排进各层，每层末尾留出摆件位置
    const usable = W - side * 2 - inner * 2 - ornament;
    const rows = [];
    let cur = [], used = 0;
    for (const bk of books) {
        if (cur.length && used + bk.w > usable) { rows.push(cur); cur = []; used = 0; }
        cur.push(bk); used += bk.w + gap;
    }
    if (cur.length) rows.push(cur);
    const nRows = Math.max(2, rows.length);
    const H = top + nRows * rowH + 44;
    const base = top + nRows * rowH;
    const p = [];
    // 框架：两侧立柱 + 顶板淡线 + 底座
    p.push('<path d="M' + side + ' ' + top + 'V' + (base + 8) + 'M' + (W - side) + ' ' + top + 'V' + (base + 8) + '"/>');
    p.push('<path class="soft" d="M' + (side + 6) + ' ' + (top + 4) + 'H' + (W - side - 6) + '"/>');
    p.push('<path d="M' + (side - 6) + ' ' + (base + 8) + 'H' + (W - side + 6) + '"/>');
    for (let r = 0; r < nRows; r++) {
        const y = top + (r + 1) * rowH;
        p.push('<path d="M' + side + ' ' + y + 'H' + (W - side) + '"/><path class="soft" d="M' + side + ' ' + (y - 3) + 'H' + (W - side) + '"/>');
        if (r < nRows - 1) p.push('<text class="st-sd__diary-vol" x="' + (side + 6) + '" y="' + (y + 14) + '">VOL. ' + (SD_ROMAN[r] || (r + 1)) + '</text>'); // 最后一层贴着底座，不标
    }
    rows.forEach((row, r) => {
        const y = top + (r + 1) * rowH - 3;
        let x = side + inner;
        row.forEach((bk, i) => {
            const isLast = r === rows.length - 1 && i === row.length - 1;
            const lean = isLast && row.length > 1 && (x + bk.w + ornament) < (W - side - inner);
            if (lean) x += Math.round(bk.h * 0.2); // 斜靠：顶部倒向左邻，底部往右让出空隙
            const day = bk.e.day != null ? bk.e.day : '?';
            const top0 = y - bk.h;
            const g = '<rect x="' + x + '" y="' + top0 + '" width="' + bk.w + '" height="' + bk.h + '" rx="1"/>' +
                '<path d="M' + (x + 4) + ' ' + (top0 + 8) + 'h' + (bk.w - 8) + 'M' + (x + 4) + ' ' + (top0 + 12) + 'h' + (bk.w - 8) + 'M' + (x + 4) + ' ' + (y - 10) + 'h' + (bk.w - 8) + '"/>' +
                '<path class="soft" d="M' + (x + bk.w / 2) + ' ' + (top0 + 20) + 'v6"/>' +
                '<text class="st-sd__diary-num" x="' + (x + bk.w / 2) + '" y="' + (top0 + bk.h / 2 + 8) + '" text-anchor="middle">' + escapeHtml(String(day)) + '</text>';
            p.push('<g class="st-sd__diary-book" data-diary="' + escapeHtml(String(bk.e.id)) + '" role="button" tabindex="0"><title>第 ' + escapeHtml(String(day)) + ' 天</title>' +
                (lean ? '<g transform="rotate(-11 ' + x + ' ' + y + ')">' + g + '</g>' : g) + '</g>');
            x += bk.w + gap;
        });
    });
    // 末层摆件：书立 + 一盏线稿烛台（纯装饰）
    {
        const r = Math.max(0, rows.length - 1);
        const y = top + (r + 1) * rowH - 3;
        const ox = W - side - inner - 30;
        p.push('<g class="st-sd__diary-ornament"><path d="M' + ox + ' ' + y + 'V' + (y - 40) + 'h4V' + (y - 4) + 'h14"/>' +
            '<path d="M' + (ox + 24) + ' ' + y + 'h12M' + (ox + 30) + ' ' + y + 'v-22"/><rect x="' + (ox + 27) + '" y="' + (y - 34) + '" width="6" height="12"/>' +
            '<path class="soft" d="M' + (ox + 30) + ' ' + (y - 34) + 'c-3-4 0-8 0-10c0 2 3 6 0 10z"/></g>');
    }
    // 空层：几本虚线书影，表示「待续」
    for (let r = rows.length; r < nRows; r++) {
        const y = top + (r + 1) * rowH - 3;
        let x = side + inner;
        const ghost = [26, 30, 24, 28, 25];
        ghost.forEach((w, i) => {
            const h = 66 + (i % 3) * 8;
            p.push('<rect class="st-sd__diary-ghost" x="' + x + '" y="' + (y - h) + '" width="' + w + '" height="' + h + '" rx="1"/>');
            x += w + gap;
        });
        p.push('<text class="st-sd__diary-vol" x="' + (x + 10) + '" y="' + (y - 8) + '">待续 · TO BE WRITTEN</text>');
    }
    if (!entries.length) {
        p.push('<text class="st-sd__diary-empty" x="' + (W / 2) + '" y="' + (top + rowH - 46) + '" text-anchor="middle">书架还空着 · 天数推进后会自动写日记</text>');
    }
    const days = entries.map(e => e.day).filter(d => d != null);
    p.push('<text class="st-sd__diary-vol" x="' + (side + 2) + '" y="' + (H - 6) + '">DIARY · ' + entries.length + ' 册</text>');
    if (days.length) {
        p.push('<text class="st-sd__diary-vol" x="' + (W - side - 2) + '" y="' + (H - 6) + '" text-anchor="end">DAY ' + String(Math.min(...days)).padStart(3, '0') + ' — ' + String(Math.max(...days)).padStart(3, '0') + '</text>');
    }
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" class="st-sd__diary-svg" xmlns="http://www.w3.org/2000/svg">' + p.join('') + '</svg>';
}

function renderDiary() {
    const el = $('#st-serendipity .st-sd__diary');
    if (!el.length) return;
    const list = diaryEntries();
    el.html(sdSec('01', '日记书架', list.length + ' 册') + '<div class="st-sd__diary-stage"></div>');
    const stage = el.find('.st-sd__diary-stage');
    stage.html(buildDiaryShelfSvg(list, stage[0].clientWidth || el[0].clientWidth || 640));
}

function openDiaryModal(diaryId) {
    const overlay = $('#st-serendipity .st-sd__diary-overlay');
    if (!overlay.length) return;
    const d = (Array.isArray(settings.diary) ? settings.diary : []).find(x => x.id === diaryId);
    if (!d) return;
    overlay.find('.st-sd__diary-modal-day').text('DIARY · DAY ' + (d.day != null ? String(d.day).padStart(3, '0') : '???'));
    overlay.find('.st-sd__diary-modal-title').text('第 ' + (d.day != null ? d.day : '?') + ' 天');
    const head = [d.weekday, d.weather, d.place].filter(Boolean).map(x => '<span>' + escapeHtml(x) + '</span>').join('');
    overlay.find('.st-sd__diary-modal-body').html(d.text
        ? (head ? '<div class="st-sd__diary-head">' + head + '</div>' : '') + '<div class="st-sd__diary-text">' + escapeHtml(d.text).replace(/\n+/g, '</p><p>').replace(/^/, '<p>').replace(/$/, '</p>') + '</div>'
        : '<div class="st-sd__floor-empty">这天还没有日记内容。</div>');
    overlay.find('.st-sd__diary-modal-body').append('<div class="st-sd__floor-redo-row"><button type="button" class="st-sd__diary-del" data-id="' + escapeHtml(d.id) + '">删除这篇</button> <button type="button" class="st-sd__diary-redo" data-id="' + escapeHtml(d.id) + '">重新生成这一天</button></div>');
    overlay.show();
}
// 旧日记没存原文范围：按这天的时间线条目推算（这天第一条 → 下一天第一条之前）
function diaryRangeOf(d) {
    if (typeof d.srcStart === 'number' && typeof d.srcEnd === 'number') return { s: d.srcStart, e: d.srcEnd };
    const idxOf = t => (t && typeof t.srcIdx === 'number' ? t.srcIdx : null);
    const same = settings.timeline.filter(t => t && t.day === d.day).map(idxOf).filter(x => x != null);
    if (!same.length) return null;
    const later = settings.timeline.filter(t => t && t.day != null && t.day > d.day).map(idxOf).filter(x => x != null);
    const s = Math.min(...same);
    const e = later.length ? Math.min(...later) - 1 : chat.length - 1;
    return e >= s ? { s, e } : null;
}
// 重新生成某一天的日记（用户觉得写得不对时）：覆盖原文，保留日期、天气、地点
async function regenerateDiaryEntry(diaryId) {
    const d = (settings.diary || []).find(x => x.id === diaryId);
    if (!d) return;
    const rg = diaryRangeOf(d);
    if (!rg) { toastr.warning('找不到这天对应的聊天记录，无法重新生成'); return; }
    try {
        const text = await generateDiaryEntry(d.day, rg.s, rg.e);
        if (!text) { toastr.warning('这天的对话内容不够，写不出日记'); return; }
        d.text = text; d.at = Date.now(); d.srcStart = rg.s; d.srcEnd = rg.e;
        await saveSettingsImmediate();
        renderDiary();
        openDiaryModal(diaryId);
        toastr.success('第 ' + d.day + ' 天的日记已重新生成');
    } catch (e) {
        console.error('[Serendipity] 日记重新生成失败：', e);
        toastr.error('日记重新生成失败：' + safeErrorText(e));
    }
}
function closeDiaryModal() {
    const overlay = $('#st-serendipity .st-sd__diary-overlay');
    if (overlay.length) overlay.hide();
}

// 调摘要 API 把一天内容写成一条叙事日记（带重试）
async function diaryChunk(text, who) {
    const me = (who && who.char) || '角色', you = (who && who.user) || '你';
    const systemPrompt = [
        '你就是「' + me + '」。请以' + me + '的第一人称，写下今天的日记，写给自己看。',
        '要求：',
        '1. 只输出日记正文，不要标题、日期、星号、序号，也不要任何解释。',
        '2. 用「我」写，称呼对方为「' + you + '」或「你」；只写' + me + '亲眼见到、亲耳听到、亲身感受到的，不要写' + me + '不可能知道的事。',
        '3. 口吻就是' + me + '平时说话的口吻，像真人写日记：挑今天最在意的一两件事，写下当时的心情和想法，不要流水账。',
        '4. 篇幅短：150～300 字，一到两段。',
    ].join('\n');
    let lastErr;
    for (let attempt = 1; attempt <= 5; attempt++) {
        try {
            const raw = await callTaskWithFallback('incremental_digest', { prompt: text, systemPrompt });
            const out = String(raw || '').replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '').trim().slice(0, 700);
            if (!out) throw new Error('日记生成返回空内容');
            return out;
        } catch (e) {
            lastErr = e;
            const msg = String(e && e.message ? e.message : e);
            const rateLimited = /429|rate.?limit|rate_limit_exceeded|频繁|过于频繁/i.test(msg);
            console.warn('[Serendipity] 日记生成第 ' + attempt + ' 次失败' + (rateLimited ? '（限流）' : '') + '：', e);
            if (attempt < 5) {
                const delay = rateLimited ? 8000 * attempt : 1500 * attempt;
                await new Promise(r => setTimeout(r, delay));
            }
        }
    }
    throw lastErr;
}

// 把 [startIdx, endIdx] 的消息总结成一条日记正文；内容太少返回 null
async function generateDiaryEntry(day, startIdx, endIdx) {
    const items = chat.slice(startIdx, endIdx + 1).map((m, i) => ({ m, i: i + startIdx }))
        .filter(x => x.m && typeof x.m.mes === 'string' && x.m.mes.trim() && !isSysMsg(x.m));
    if (items.length < 2) return null;
    const compBudget = resolveTokenBudget(settings.tokenBudget, getTaskModelContext('incremental_digest'));
    const chunks = buildCompressTranscript(items, COMPRESS_CHUNK_MAX, compBudget.maxChunk);
    const who = {
        char: (items.find(x => !x.m.is_user && x.m.name) || {}).m ? items.find(x => !x.m.is_user && x.m.name).m.name : (activeChar || ''),
        user: (items.find(x => x.m.is_user && x.m.name) || {}).m ? items.find(x => x.m.is_user && x.m.name).m.name : '',
    };
    if (chunks.length <= 1) return diaryChunk(chunks[0] || '', who);
    // 一天太长要分段时，先分段做要点（便宜），最后只写一篇日记
    const parts = await runCompressPool(chunks.map(c => () => compressChunkRetry(c)), COMPRESS_CONCURRENCY);
    return diaryChunk(parts.join('\n\n'), who);
}

// 待写队列：旧版单条 diaryPending 迁移进队列
function diaryQueueOf() {
    if (!Array.isArray(settings.diaryQueue)) settings.diaryQueue = [];
    if (settings.diaryPending) { settings.diaryQueue.push(settings.diaryPending); settings.diaryPending = null; }
    return settings.diaryQueue;
}

// 按「轮所属的天」切段：这一轮的天数比当前段大，就把当前段（到本轮之前）挂进待写队列。
// 只看轮次自己的天数，所以时间卡手动改天数、跳过某天，都不会让那一天漏掉日记；回忆/倒退的轮不切段。
function scheduleDiaryForRound(roundDay, roundFirstIdx) {
    if (roundDay == null || isNaN(roundDay) || roundFirstIdx == null) return;
    const queue = diaryQueueOf();
    const hasStart = typeof settings.diaryDayStartIdx === 'number' && settings.diaryDayStartIdx >= 0;
    if (settings.diaryCurDay == null) {
        // 旧数据升级：已有段起点且上一篇日记之后还隔着天，就认为当前段是「上一篇的下一天」，补写中间漏掉的那天
        const last = (settings.diary || []).reduce((mx, d) => (d && d.day != null && (mx == null || d.day > mx)) ? d.day : mx, null);
        settings.diaryCurDay = (hasStart && last != null && last + 1 < roundDay) ? last + 1 : roundDay;
        if (!hasStart) settings.diaryDayStartIdx = roundFirstIdx;
    }
    if (roundDay <= settings.diaryCurDay) return; // 同一天，或回忆/倒退，不切段
    const startIdx = hasStart ? settings.diaryDayStartIdx : 0;
    const endIdx = roundFirstIdx - 1;
    if (endIdx >= startIdx) queue.push({ day: settings.diaryCurDay, startIdx, endIdx, tries: 0 });
    settings.diaryCurDay = roundDay;
    settings.diaryDayStartIdx = roundFirstIdx; // 新的一天从本轮开始
}

// 逐条生成待写日记并写进 settings.diary；失败的留在队列里下一轮重试（连续 5 次失败放弃并提示）；不阻断总结
let diaryBusy = false;
async function processPendingDiary() {
    if (!settings || diaryBusy) return;
    const queue = diaryQueueOf();
    if (!queue.length) return;
    diaryBusy = true;
    const st = settings;
    try {
        let changed = false;
        for (const p of [...queue]) {
            try {
                const text = await generateDiaryEntry(p.day, p.startIdx, p.endIdx);
                if (settings !== st) return; // 期间切换了聊天
                if (text) {
                    const dayItems = settings.timeline.filter(t => t && t.day === p.day);
                    const lastOfDay = dayItems[dayItems.length - 1] || {};
                    settings.diary.push({
                        id: uid(), day: p.day, text, at: Date.now(), srcStart: p.startIdx, srcEnd: p.endIdx,
                        weekday: weekdayOf(lastOfDay.time) || weekdayOf(settings.storyTime),
                        weather: (settings.dayWeather && settings.dayWeather[p.day]) || '',
                        place: lastOfDay.location || '',
                    });
                    toastr.info('已为第 ' + p.day + ' 天写了一条日记');
                }
                settings.diaryQueue = settings.diaryQueue.filter(x => x !== p);
                changed = true;
            } catch (e) {
                p.tries = (p.tries || 0) + 1;
                console.error('[Serendipity] 日记生成失败（第 ' + p.day + ' 天，第 ' + p.tries + ' 次）：', e);
                if (p.tries >= 5) {
                    settings.diaryQueue = settings.diaryQueue.filter(x => x !== p);
                    toastr.warning('第 ' + p.day + ' 天的日记连续生成失败，已放弃，可检查日记所用模型后重新总结');
                    changed = true;
                }
            }
        }
        if (changed) {
            try { await saveSettingsImmediate(); } catch (e) { console.warn('[Serendipity] 日记保存失败：', e); }
            renderDiary();
        }
    } finally {
        diaryBusy = false;
    }
}

// ---------------- 地图（地点自动布局） ----------------
// 时间轴里每个地点的到访记录（按时间轴顺序），当前地点即使还没进时间轴也算一次
function mapVisits() {
    const by = new Map();
    const order = [];
    const tl = (Array.isArray(settings.timeline) ? settings.timeline : []).map((t, i) => ({ t, i })).filter(x => x.t);
    tl.sort((a, b) => ((a.t.day != null ? a.t.day : 1e9) - (b.t.day != null ? b.t.day : 1e9)) || (a.i - b.i)); // 按天排，同一天保持原顺序
    for (const { t } of tl) {
        const name = typeof t.location === 'string' ? t.location.trim() : '';
        if (!name) continue;
        if (!by.has(name)) by.set(name, []);
        by.get(name).push({ day: t.day, time: t.time || '', period: t.period || '', event: t.event || '' });
        order.push(name);
    }
    const here = typeof settings.storyLocation === 'string' ? settings.storyLocation.trim() : '';
    if (here && !by.has(here)) { by.set(here, [{ day: settings.storyDay, time: settings.storyTime || '', period: settings.storyPeriod || '', event: '（当前所在）' }]); order.push(here); }
    return { by, order, here };
}

function collectMapLocations() {
    const { by, order } = mapVisits();
    const firstSeen = [];
    for (const n of order) if (!firstSeen.includes(n)) firstSeen.push(n);
    return firstSeen.map(name => ({ name, count: by.get(name).length }));
}

// 布局：地点放在「世界坐标」里，已有地点不动，新地点挂在上一个去过的地点旁边 → 大陆一点点长出来。
// mapLayout=2 是这套布局；旧版本存的平面坐标（nx/ny）直接作废重排一次。
function rebuildMap() {
    const { order } = mapVisits();
    const locs = collectMapLocations();
    const prev = settings.mapLayout === 2
        ? new Map((Array.isArray(settings.map) ? settings.map : []).filter(m => m && Number.isFinite(m.wx)).map(m => [m.name, m]))
        : new Map();
    settings.map = layoutPlaces(locs, order, prev).map(q => ({ id: q.id || uid(), name: q.name, count: q.count, wx: q.wx, wy: q.wy }));
    settings.mapLayout = 2;
    if (!Number.isFinite(settings.mapSeed)) settings.mapSeed = Math.floor(Math.random() * 1e9); // 地形噪声种子：每个聊天一块独有的大陆
}

let mapView = 'map';      // 'map' 平面地图 | 'globe' 地球
let globeHandle = null;

function renderMap() {
    const el = $('#st-serendipity .st-sd__map');
    if (!el.length) return;
    const sig = collectMapLocations().map(l => l.name + ':' + l.count).join('|');
    if (sig !== settings.mapSignature || settings.mapLayout !== 2 || !Number.isFinite(settings.mapSeed)) {
        rebuildMap();
        settings.mapSignature = sig;
        saveSettings();
    }
    if (globeHandle) { globeHandle.destroy(); globeHandle = null; }
    const places = Array.isArray(settings.map) ? settings.map : [];
    const views = '<span class="st-sd__map-views">' +
        '<button type="button" class="st-sd__map-view' + (mapView === 'map' ? ' is-on' : '') + '" data-view="map" title="地图" aria-label="地图"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 5l5-2 6 2 5-2v12l-5 2-6-2-5 2z"/><path d="M7 3v12M13 5v12"/></svg></button>' +
        '<button type="button" class="st-sd__map-view' + (mapView === 'globe' ? ' is-on' : '') + '" data-view="globe" title="地球" aria-label="地球"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8"/><ellipse cx="10" cy="10" rx="3.5" ry="8"/><path d="M2 10h16M3.5 6h13M3.5 14h13"/></svg></button></span>';
    el.html('<div class="st-sd__sec"><b>01</b><h3>' + (mapView === 'globe' ? '行迹地球' : '行迹地图') + '</h3><i></i>' + views + '</div><div class="st-sd__map-stage"></div>');
    const stage = el.find('.st-sd__map-stage');
    if (!places.length) {
        stage.html('<div class="st-sd__floor-empty">还没有地点。剧情里出现地点后，第一块陆地会从这里长出来。</div>');
        return;
    }
    const { order, here } = mapVisits();
    const W = Math.max(300, Math.round(stage[0].clientWidth || el[0].clientWidth || 640));
    const lite = (window.matchMedia && matchMedia('(pointer: coarse)').matches) || W < 700;
    if (mapView === 'globe') {
        const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
        globeHandle = mountGlobe(stage[0], { places, here, seed: settings.mapSeed, reduce, lite });
        return;
    }
    const H = Math.max(280, Math.min(560, Math.round(W * (W < 520 ? 1.05 : 0.58))));
    stage.html(mapSvg({ W, H, places, routeNames: order, here, seed: settings.mapSeed }));
}

// 点地点：弹窗列出到访记录（第几天 / 时间 / 发生了什么）
function openPlaceModal(name) {
    const overlay = $('#st-serendipity .st-sd__place-overlay');
    if (!overlay.length) return;
    const { by, here } = mapVisits();
    const visits = by.get(name) || [];
    const days = visits.map(v => v.day).filter(d => d != null);
    overlay.find('.st-sd__place-modal-k').text('PLACE · ' + visits.length + ' 次到访' + (name === here ? ' · 当前所在' : ''));
    overlay.find('.st-sd__place-modal-name').text(name);
    overlay.find('.st-sd__place-modal-sub').text(days.length ? ('第 ' + Math.min(...days) + ' 天 — 第 ' + Math.max(...days) + ' 天') : '');
    overlay.find('.st-sd__place-modal-body').html(visits.length
        ? '<ol class="st-sd__place-visits">' + visits.map(v => '<li><span class="st-sd__place-when">' + (v.day != null ? 'DAY ' + String(v.day).padStart(3, '0') : 'DAY ???') + (v.time ? ' · ' + escapeHtml(v.time) : '') + '</span><span class="st-sd__place-what">' + escapeHtml(v.event || '（没有记录事件）') + '</span></li>').join('') + '</ol>'
        : '<div class="st-sd__floor-empty">还没有到访记录。</div>');
    overlay.show();
}
function closePlaceModal() {
    const overlay = $('#st-serendipity .st-sd__place-overlay');
    if (overlay.length) overlay.hide();
}
function closeFloorModal() {
    const overlay = $('#st-serendipity .st-sd__floor-overlay');
    if (overlay.length) overlay.hide();
}

function renderMemories() {
    renderSummaryStatus();

    $('#st-serendipity .st-sd__mem-toggle').prop('checked', !!settings.memoryEnabled);
    syncIntroToggle();
    renderStoryTime();
    renderWorldSelect();
    updateInjectHint();
    renderWorldAlert();
    // 永久记忆列表已移除：不再叠成面板列表，改为每 100 层滚动区间摘要写进 char history（见「摘要」页）。
}

// ---------------- 向量召回（语义搜索）UI ----------------
// 单独一个类目：输入一句话，直接调酒馆「向量存储」查一次，列出按相似度排序、会被语义召回的记忆原文。
// 复刻 ST 向量存储扩展的请求体构造（读 extension_settings.vectors 的源/模型），保证与每轮真实召回同配置。

const VECTOR_SOURCE_LABELS = {
    transformers: '本地 (transformers)',
    openai: 'OpenAI',
    ollama: 'Ollama',
    siliconflow: '硅基流动',
    vllm: 'vLLM（可当通用 OpenAI 兼容接口）',
    llamacpp: 'llama.cpp',
    koboldcpp: 'KoboldCpp',
    palm: 'Google (Palm)',
    vertexai: 'Google Vertex AI',
    cohere: 'Cohere',
    openrouter: 'OpenRouter',
    togetherai: 'Together AI',
    mistral: 'Mistral',
    nomicai: 'Nomic AI',
    chutes: 'Chutes',
    nanogpt: 'NanoGPT',
    electronhub: 'ElectronHub',
    workers_ai: 'Cloudflare Workers AI',
    webllm: 'WebLLM（浏览器本地）',
    extras: 'Extras',
};

function vectorSourceLabel(src) {
    return VECTOR_SOURCE_LABELS[src] || src || '（未设置）';
}

function vectorSourceModel(vs) {
    if (!vs) return '';
    const m = {
        openai: vs.openai_model,
        electronhub: vs.electronhub_model,
        openrouter: vs.openrouter_model,
        cohere: vs.cohere_model,
        togetherai: vs.togetherai_model,
        ollama: vs.ollama_model,
        vllm: vs.vllm_model,
        webllm: vs.webllm_model,
        palm: vs.google_model,
        vertexai: vs.google_model,
        chutes: vs.chutes_model,
        nanogpt: vs.nanogpt_model,
        siliconflow: vs.siliconflow_model,
        workers_ai: vs.workers_ai_model,
    }[vs.source];
    return m ? String(m) : '';
}

// 与酒馆 vectors 扩展 getVectorsRequestBody 保持一致：读源对应的模型/接口地址拼进请求体
function vectorsRequestBody(args = {}) {
    const vs = extension_settings.vectors;
    const body = Object.assign({}, args);
    if (!vs) return body;
    switch (vs.source) {
        case 'extras':
            body.extrasUrl = extension_settings.apiUrl;
            body.extrasKey = extension_settings.apiKey;
            break;
        case 'electronhub':
            body.model = vs.electronhub_model;
            break;
        case 'openrouter':
            body.model = vs.openrouter_model;
            break;
        case 'togetherai':
            body.model = vs.togetherai_model;
            break;
        case 'openai':
            body.model = vs.openai_model;
            break;
        case 'cohere':
            body.model = vs.cohere_model;
            break;
        case 'ollama':
            body.model = vs.ollama_model;
            body.apiUrl = vs.use_alt_endpoint ? vs.alt_endpoint_url : textgenerationwebui_settings.server_urls[textgen_types.OLLAMA];
            body.keep = !!vs.ollama_keep;
            break;
        case 'llamacpp':
            body.apiUrl = vs.use_alt_endpoint ? vs.alt_endpoint_url : textgenerationwebui_settings.server_urls[textgen_types.LLAMACPP];
            break;
        case 'vllm':
            body.apiUrl = vs.use_alt_endpoint ? vs.alt_endpoint_url : textgenerationwebui_settings.server_urls[textgen_types.VLLM];
            body.model = vs.vllm_model;
            break;
        case 'webllm':
            body.model = vs.webllm_model;
            break;
        case 'palm':
            body.model = vs.google_model;
            body.api = 'makersuite';
            break;
        case 'vertexai':
            body.model = vs.google_model;
            body.api = 'vertexai';
            body.vertexai_auth_mode = oai_settings.vertexai_auth_mode;
            body.vertexai_region = oai_settings.vertexai_region;
            body.vertexai_express_project_id = oai_settings.vertexai_express_project_id;
            break;
        case 'chutes':
            body.model = vs.chutes_model;
            break;
        case 'nanogpt':
            body.model = vs.nanogpt_model;
            break;
        case 'siliconflow':
            body.model = vs.siliconflow_model;
            body.siliconflow_endpoint = oai_settings.siliconflow_endpoint;
            break;
        case 'workers_ai':
            body.model = vs.workers_ai_model || '@cf/baai/bge-m3';
            body.workers_ai_account_id = oai_settings.workers_ai_account_id;
            break;
        default:
            break;
    }
    return body;
}

function recallScopeNames() {
    const names = Array.isArray(world_names) ? [...world_names] : [];
    const archived = settings.archivedWorldBook || settings.worldBook || '';
    if (archived && !names.includes(archived)) names.unshift(archived);
    return names;
}

// 预览范围下拉：可按搜索框过滤；已选中的范围即使不匹配也保留，避免搜索时悄悄换掉
function renderRecallScope() {
    const panel = $('#st-serendipity');
    const worldSelect = panel.find('.st-sd__recall-world');
    if (!worldSelect.length) return;
    const prevScope = String(worldSelect.val() || '');
    const names = recallScopeNames();
    const query = String(panel.find('.st-sd__recall-world-search').val() || '').trim();
    const hits = filterWorldNames(names, query);
    const shown = hits.slice();
    if (prevScope.startsWith('world:') && names.includes(prevScope.slice(6)) && !shown.includes(prevScope.slice(6))) shown.unshift(prevScope.slice(6));
    let html = '<option value="own">Serendipity 当前聊天的索引（实际召回用的）</option>'
        + shown.map(n => `<option value="world:${escapeHtml(n)}">世界书：${escapeHtml(n)}</option>`).join('');
    if (query && !hits.length) html += '<option value="" disabled>没有匹配的世界书</option>';
    worldSelect.html(html);
    const keep = prevScope && worldSelect.find('option').filter(function () { return this.value === prevScope; }).length;
    worldSelect.val(keep ? prevScope : 'own');
    panel.find('.st-sd__recall-world-search').attr('title', query ? ('匹配 ' + hits.length + ' / ' + names.length + ' 本') : ('共 ' + names.length + ' 本世界书'));
}

function renderRecall() {
    const panel = $('#st-serendipity');
    const statusEl = panel.find('.st-sd__recall-status');
    const worldSelect = panel.find('.st-sd__recall-world');
    if (!statusEl.length) return;
    panel.find('.st-sd__vec-toggle').prop('checked', !!settings.archiveVectorized);

    const issue = embedIssue();
    if (issue) {
        statusEl.html('<div class="st-sd__recall-warn">' + escapeHtml(issue) + '。</div>');
    } else {
        const chips = ['<span class="st-sd__recall-chip"><em>EMBEDDINGS</em>' + escapeHtml(embedModelName()) + '</span>'];
        // 「预览酒馆世界书向量」仍依赖酒馆向量存储，单独提示；Serendipity 自己的索引已不依赖它
        const vs = extension_settings.vectors;
        if (vs) {
            chips.push(vs.enabled_world_info
                ? '<span class="st-sd__recall-chip st-sd__recall-chip--ok" title="仅「预览酒馆世界书向量」时需要；Serendipity 自己的索引不依赖它"><em>酒馆世界书向量化</em>已启用</span>'
                : '<span class="st-sd__recall-chip st-sd__recall-chip--warn" title="仅「预览酒馆世界书向量」时需要；Serendipity 自己的索引不依赖它"><em>酒馆世界书向量化</em>未启用</span>');
        }
        statusEl.html(chips.join(''));
    }

    // 预览调参默认值：固定 0.25 / 5；用户手改过就保留
    const thresholdInput = panel.find('.st-sd__recall-threshold');
    const topkInput = panel.find('.st-sd__recall-topk');
    if (!thresholdInput.val()) thresholdInput.val(0.25);
    if (!topkInput.val()) topkInput.val(5);

    // 预览范围：默认是 Serendipity 自己的索引；也可以选一本世界书看酒馆向量存储里的归档向量
    renderRecallScope();

    // 注入正文控件回填（只在首次/切角色时覆盖，避免用户正在输入时被刷新打断）
    const sr = settings.semanticRecall || {};
    const injectToggle = panel.find('.st-sd__recall-inject-toggle');
    const injectTopk = panel.find('.st-sd__recall-inject-topk');
    const injectThreshold = panel.find('.st-sd__recall-inject-threshold');
    const injectQueryTopk = panel.find('.st-sd__recall-inject-querytopk');
    if (injectToggle.length) injectToggle.prop('checked', !!sr.enabled);
    if (injectTopk.length) injectTopk.val(Number(sr.topK) || 4);
    if (injectThreshold.length) injectThreshold.val(sr.threshold != null ? Number(sr.threshold) : 0.25);
    if (injectQueryTopk.length) injectQueryTopk.val(Number(sr.queryTopK) || 20);
    panel.find('.st-sd__recall-inject-budget').val(sr.charBudget != null ? Number(sr.charBudget) : 1500);
    renderRecallIndexState();
}

// 预览 Serendipity 自己的索引：和实际召回用同一个集合、同一套查询参数，只是不加权重排、不去重，直接看向量相似度排序
async function runOwnSemanticSearch(query) {
    const panel = $('#st-serendipity');
    const list = panel.find('.st-sd__recall-list');
    const issue = embedIssue();
    if (issue) { list.html('<div class="st-sd__empty">' + escapeHtml(issue) + '。</div>'); return; }
    const key = currentDataKey();
    if (!key) { list.html('<div class="st-sd__empty">当前没有选中角色或群聊，没有可预览的索引。</div>'); return; }
    const st = settings;
    const thresholdRaw = parseFloat(panel.find('.st-sd__recall-threshold').val());
    const topkRaw = parseInt(panel.find('.st-sd__recall-topk').val(), 10);
    const threshold = (!isNaN(thresholdRaw) && thresholdRaw >= 0) ? thresholdRaw : 0;
    const topK = (!isNaN(topkRaw) && topkRaw >= 1) ? topkRaw : 5;
    list.html('<div class="st-sd__empty">正在语义搜索…</div>');
    try {
        const store = loadEmbedStore(key);
        const indexed = store.model === embedModelSignature() ? store.items.size : 0;
        if (currentDataKey() !== key || settings !== st) return;
        if (!indexed) {
            list.html('<div class="st-sd__empty">本聊天的索引还是空的。到上面开启「注入正文」让它自动建索引，或点「清空并重建」。</div>');
            return;
        }
        const meta = await queryLocalVectors(query, topK, threshold);
        if (currentDataKey() !== key || settings !== st) return;
        if (!meta.length) {
            list.html('<div class="st-sd__empty">没有召回任何条目（索引里有 ' + indexed + ' 条向量，但相似度都低于阈值 ' + escapeHtml(String(threshold)) + '）。把「阈值」调低到 0 再试。</div>');
            return;
        }
        const itemMap = {};
        for (const it of buildRecallItems()) itemMap[it.id] = it;
        let stale = 0;
        list.html(meta.map((m, i) => {
            const it = itemMap[m.index];
            const ok = it && Number(m.hash) === recallHash(it);
            if (!ok) stale++;
            const head = ok ? (recallTimeLabel(it) + (it.tag ? ' [' + it.tag + ']' : '') + (it.importance ? ' ' + it.importance + '级' : '')) : '（该条已被删改，索引尚未同步，不会被注入）';
            const body = ok ? it.body : String(m.text || '').trim();
            const sc = Number(m.score);
            const meter = Number.isFinite(sc) ? '<div class="st-sd__recall-score"><i style="width:' + Math.max(2, Math.min(100, sc * 100)).toFixed(1) + '%"></i><em>' + sc.toFixed(2) + '</em></div>' : '';
            return '<div class="st-sd__recall-item' + (ok ? '' : ' st-sd__recall-item--stale') + '">'
                + '<div class="st-sd__recall-rank">' + String(i + 1).padStart(2, '0') + '</div>'
                + '<div class="st-sd__recall-body"><div class="st-sd__recall-meta">' + escapeHtml(head) + '</div>' + meter + '<div class="st-sd__recall-text">' + escapeHtml(body) + '</div></div>'
                + '<button type="button" class="st-sd__recall-copy" title="复制这段记忆原文">复制</button>'
                + '</div>';
        }).join(''));
        toastr.success('命中 ' + meta.length + ' 条（按相似度从高到低）' + (stale ? '，其中 ' + stale + ' 条已过期' : ''));
    } catch (e) {
        console.error('[Serendipity] 预览语义搜索失败：', e);
        list.html('<div class="st-sd__empty">语义搜索失败：' + escapeHtml(e && e.message ? e.message : String(e)) + '</div>');
    }
}

async function runSemanticSearch() {
    const panel = $('#st-serendipity');
    const scope = String(panel.find('.st-sd__recall-world').val() || 'own');
    const query = String(panel.find('.st-sd__recall-input').val() || '').trim();
    const list = panel.find('.st-sd__recall-list');
    if (!query) { toastr.warning('请输入要搜索的一句话'); return; }
    if (scope === 'own') { await runOwnSemanticSearch(query); return; }
    const world = scope.replace(/^world:/, '').trim();
    if (!world) { toastr.warning('请先选择要查询的范围'); return; }
    const vs = extension_settings.vectors;
    const issue = semanticSourceIssue(vs);
    if (issue) { list.html('<div class="st-sd__empty">' + escapeHtml(issue) + '。</div>'); return; }
    if (!vs.enabled_world_info) {
        toastr.warning('酒馆向量存储的「世界书向量化」还没启用，向量库里可能没有数据', undefined, { timeOut: 4000 });
    }
    list.html('<div class="st-sd__empty">正在语义搜索…</div>');
    try {
        const body = vectorsRequestBody({});
        body.collectionId = 'world_' + getStringHash(world);
        body.searchText = query;
        const thresholdRaw = parseFloat(panel.find('.st-sd__recall-threshold').val());
        const topkRaw = parseInt(panel.find('.st-sd__recall-topk').val(), 10);
        body.topK = (!isNaN(topkRaw) && topkRaw >= 1) ? topkRaw : (Number(vs.max_entries) || 5);
        body.threshold = (!isNaN(thresholdRaw) && thresholdRaw >= 0) ? thresholdRaw : (Number(vs.score_threshold) || 0);
        body.source = vs.source;
        const resp = await fetch('/api/vector/query', {
            method: 'POST',
            headers: getRequestHeaders(),
            body: JSON.stringify(body),
        });
        if (!resp.ok) {
            const t = await resp.text();
            throw new Error('HTTP ' + resp.status + (t ? '：' + String(t).slice(0, 200) : ''));
        }
        const data = await resp.json();
        const meta = Array.isArray(data.metadata) ? data.metadata : [];
        if (!meta.length) {
            list.html('<div class="st-sd__empty">没有召回任何记忆。可能原因：这本世界书还没被向量化（需开着世界书向量化、跑过至少一轮生成，向量库才会索引这些条目）、相似度都低于阈值（' + escapeHtml(String(body.threshold)) + '）、或这本世界书里没有标记为向量化的条目。</div>');
            return;
        }
        list.html(meta.map((it, i) => {
            const text = String(it.text || '').trim();
            return '<div class="st-sd__recall-item">'
                + '<div class="st-sd__recall-rank">' + String(i + 1).padStart(2, '0') + '</div>'
                + '<div class="st-sd__recall-body"><div class="st-sd__recall-text">' + escapeHtml(text) + '</div></div>'
                + '<button type="button" class="st-sd__recall-copy" title="复制这段记忆原文">复制</button>'
                + '</div>';
        }).join(''));
        toastr.success('语义召回命中 ' + meta.length + ' 条（按相似度从高到低）');
    } catch (e) {
        console.error('[Serendipity] 语义搜索失败：', e);
        list.html('<div class="st-sd__empty">语义搜索失败：' + escapeHtml(e && e.message ? e.message : String(e)) + '</div>');
    }
}

// ---------------- 语义召回注入（对 Serendipity 自己的数据做语义召回，注入正文） ----------------
// 复用酒馆向量存储的 embedding 源，把记忆/时间线/人物/关系/伏笔/世界状态存进独立集合，
// 数据变化后同步索引；每次生成前按最新对话语义召回 + 重要性/时间/角色加权重排 + 去重，注入正文。

function semanticCollectionId() {
    return 'serendipity_' + getStringHash(currentDataKey() || currentCharKey() || 'default');
}

// embedding 源签名：源 + 模型变了就视为不兼容（向量需全量重建）
function semanticModelSignature(vs) {
    if (!vs) return '';
    return String(vs.source) + '|' + vectorSourceModel(vs);
}

// 单个人物实体 → 一行文本（与 npcText 同格式，供嵌入/注入）
function entityRecallText(e) {
    return e.name
        + (entityDomain(e) ? '（' + entityDomain(e) + '）' : '')
        + (e.age ? '，' + e.age + '岁' : '')
        + (e.note ? '，' + e.note : '')
        + (e.goal ? '；目标：' + e.goal : '')
        + (e.secret ? '；秘密：' + e.secret : '')
        + (e.promise ? '；承诺：' + e.promise : '');
}

// text = 写入向量库的文本（改动会触发重新嵌入，保持不变）；extra = 注入时用的结构化时间元数据：
// { tag: 类型标签, body: 不含时间前缀的正文, time: 具体时间, location: 地点 }
function recallItem(type, id, text, importance, day, entityRef, extra) {
    const x = extra || {};
    return {
        type, id, text,
        importance: importance || '',
        day: (day == null || isNaN(day)) ? null : Number(day),
        entityRef: entityRef || '',
        tag: x.tag || '',
        body: x.body != null ? String(x.body) : text,
        time: x.time || '',
        location: x.location || '',
        dayLabel: x.dayLabel || '',
    };
}

// ---------------- 相对时间 → 时间轴（语义负责找「发生过什么」，时间轴负责决定「什么时候发生」） ----------------
// 从文本里找出相对时间词并换算成相对今天的天数偏移（只处理能精确到「天」的：昨天/昨晚/前天/大前天/N天前）；
// 以前/之前/那时候这类模糊说法不处理（只需要事件存在，不查日期）
function parseRelativeDayRefs(text) {
    const t = String(text || '');
    const refs = [];
    const seen = new Set();
    const add = (word, offset) => { if (!seen.has(word)) { seen.add(word); refs.push({ word, offset }); } };
    let rest = t;
    for (const m of t.matchAll(/大前天/g)) add(m[0], -3);
    rest = rest.replace(/大前天/g, '');
    // 排除常见误判：「前天空/前天地」「昨日重现」「第三天前往…」「三天前来…」（不用后行断言，兼容旧版 Safari）
    for (const m of rest.matchAll(/前天(?![空地际使赋然下命])|前晚|前夜(?![之])/g)) add(m[0], -2);
    for (const m of rest.matchAll(/昨天|昨晚|昨夜|昨早|昨晨|昨日(?![重再之])/g)) add(m[0], -1);
    for (const m of rest.matchAll(/(^|[^第0-9０-９一二两三四五六七八九十])([0-9０-９一二两三四五六七八九十]+)\s*天(?:之)?前(?![往进来去夕方后面])/g)) {
        const n = parseDayNumber(m[2]);
        if (n != null && n >= 1 && n <= 60) add(m[0].slice(m[1].length).replace(/\s+/g, ''), -n);
    }
    return refs;
}

// 某一天在时间轴/记忆里的已知事实（时间线事件为主）
function dayFacts(day) {
    const facts = [];
    for (const e of settings.timeline) {
        if (e.day !== day) continue;
        const bits = [e.time, e.location, e.event].filter(Boolean).join(' · ');
        if (bits) facts.push(bits);
    }
    let memCount = 0;
    for (const m of settings.permanentMemories) {
        const [f, t] = memDayRange(m);
        if (f != null && t != null && day >= f && day <= t) memCount++;
    }
    return { facts, memCount };
}

// 把对话里的相对时间换算成第几天，并附上时间轴里该天的记录：返回 { text, days }（没有相对时间返回 null）
function buildRelativeTimeBridge(queryText) {
    const cur = settings.storyDay;
    if (cur == null) return null;
    const lines = [];
    const days = new Set();
    const seenDay = new Set();
    const refs = parseRelativeDayRefs(queryText).map(r => ({ word: r.word, day: cur + r.offset }));
    for (const m of String(queryText || '').matchAll(/第\s*([0-9０-９零〇一二两三四五六七八九十百]+)\s*天/g)) {
        const d = parseDayNumber(m[1]);
        if (d != null && d !== cur) refs.push({ word: m[0].replace(/\s+/g, ''), day: d });
    }
    for (const r of refs) {
        if (r.day === cur || seenDay.has(r.word)) continue;
        seenDay.add(r.word);
        if (r.day < 0) { lines.push('- 「' + r.word + '」会早于故事开始，当前才第' + cur + '天，不要据此编造事件。'); continue; }
        if (r.day > cur) { lines.push('- 「' + r.word + '」指向第' + r.day + '天，但当前才第' + cur + '天，那是还没发生的未来。'); continue; }
        days.add(r.day);
        const { facts, memCount } = dayFacts(r.day);
        if (facts.length) lines.push('- 「' + r.word + '」= 第' + r.day + '天。时间线记录：' + facts.slice(0, 3).join('；'));
        else if (memCount) lines.push('- 「' + r.word + '」= 第' + r.day + '天。时间线没有具体事件，但那天有 ' + memCount + ' 段记忆，以资料里标注为第' + r.day + '天的内容为准。');
        else lines.push('- 「' + r.word + '」= 第' + r.day + '天。时间轴和记忆里没有那天的记录，不要编造那天发生了什么具体事件。');
    }
    if (!lines.length) return null;
    return { text: '时间对照（对话里出现了相对时间，已按当前第' + cur + '天换算，以此为准）：\n' + lines.join('\n'), days };
}

// 历史事实标签：【第N天 · 具体时间 · 地点】；没有发生时间的（人物/关系/世界状态）标为当前状态快照
function recallTimeLabel(it) {
    if (it.day == null && !it.time && !it.dayLabel) return '【当前状态】';
    const parts = [];
    if (it.dayLabel) parts.push(it.dayLabel);
    else if (it.day != null) parts.push('第' + it.day + '天');
    if (it.time) parts.push(it.time);
    if (it.location) parts.push(it.location);
    return '【' + parts.join(' · ') + '】';
}

// 把当前角色所有可召回数据拍平成条目列表（每条 = 一个可被语义检索的文本块）
function buildRecallItems() {
    const items = [];
    const memText = (m, tier) => {
        const day = m.storyDay != null ? '第' + m.storyDay + '天' : '';
        const time = m.storyTime || '';
        const when = (day || time) ? (day + (time ? ' · ' + time : '') + '：') : '';
        return '[' + tier + '] ' + when + m.text;
    };
    const memExtra = (m, tag) => ({ tag, body: m.text, time: m.storyTime || '', location: m.storyLocation || '', dayLabel: memDayLabel(m) });
    for (const m of settings.permanentMemories) if (m && m.text) items.push(recallItem('memory', m.id, memText(m, '永久记忆'), m.importance, m.storyDay, m.entityRef, memExtra(m, '永久记忆')));
    for (const t of settings.timeline) if (t && t.id) {
        const line = '第' + (t.day != null ? t.day : '?') + '天' + (t.time ? ' ' + t.time : '') + (t.location ? ' ' + t.location : '') + (t.event ? '：' + t.event : '');
        items.push(recallItem('timeline', t.id, '[时间线] ' + line, '', t.day, '', { tag: '时间线', body: t.event || '', time: t.time || '', location: t.location || '' }));
    }
    for (const e of settings.entities) if (e && e.id) {
        const body = entityRecallText(e);
        items.push(recallItem('entity', e.id, '[人物] ' + body, '', null, e.id, { tag: '人物档案', body }));
    }
    for (const l of settings.relationshipLines) if (l && l.id) {
        const a = resolveEntityRef(l.a).display;
        const b = resolveEntityRef(l.b).display;
        const cur = lineRelationText(l) + (l.current.affection ? '，好感' + l.current.affection : '') + (l.current.attitude ? '，态度' + l.current.attitude : '');
        items.push(recallItem('relation', l.id, '[关系] ' + a + ' → ' + b + '：' + cur, '', null, '', { tag: '关系', body: a + ' → ' + b + '：' + cur }));
    }
    for (const f of settings.foreshadows) if (f && f.id && f.status !== '已回收') {
        const body = '[' + f.status + '] ' + f.title + (f.note ? '（' + f.note + '）' : '');
        items.push(recallItem('foreshadow', f.id, '[伏笔] ' + body, '', f.day, '', { tag: '伏笔（埋下日）', body }));
    }
    for (const w of settings.worldState) if (w && w.id) items.push(recallItem('world', w.id, '[世界状态] ' + w.cat + '：' + w.text, '', null, '', { tag: '世界状态', body: w.cat + '：' + w.text }));
    // 剧情摘要归档也纳入自建语义召回：压缩后的旧剧情以「前情摘要」形式被按需召回，不再依赖酒馆向量存储
    for (const s of settings.summaryArchive) if (s && s.id && s.text) {
        const range = '第' + (s.from != null ? s.from : '?') + '–' + (s.to != null ? s.to : '?') + '楼';
        items.push(recallItem('summary', s.id, '[前情摘要] ' + range + '：' + s.text, '', null, '', {
            tag: '前情摘要',
            body: s.text,
            dayLabel: '前情摘要 ' + range,
        }));
    }
    // 剧情历史全部层级 + 日记：分层压缩后注入里只剩概要，原始细节靠这里按语义召回「慢慢想起来」
    for (const h of (Array.isArray(settings.charHistory) ? settings.charHistory : [])) if (h && h.id && h.text) {
        const manual = h.from == null && h.to == null;
        const range = manual ? '手动补记' : ('第' + h.from + '–' + h.to + '楼');
        items.push(recallItem('summary', h.id, '[剧情历史] ' + range + '：' + h.text, manual ? 'A' : '', h.day, '', { tag: manual ? '手动补记' : '剧情历史', body: h.text, dayLabel: range }));
    }
    for (const c of (Array.isArray(settings.charChapters) ? settings.charChapters : [])) if (c && c.id && c.text) {
        const range = '第' + c.from + '–' + c.to + '楼';
        items.push(recallItem('summary', c.id, '[剧情概要·' + (HIST_LEVEL_NAMES[c.level] || '章') + '] ' + range + '：' + c.text, '', c.dayTo, '', { tag: '剧情概要', body: c.text, dayLabel: range }));
    }
    for (const d of (Array.isArray(settings.diary) ? settings.diary : [])) if (d && d.id && d.text) {
        items.push(recallItem('summary', d.id, '[日记] 第' + d.day + '天：' + d.text, '', d.day, '', { tag: '日记', body: d.text, dayLabel: '第' + d.day + '天日记' }));
    }
    return items;
}

// 向量库里的唯一键：id + 文本。id 参与哈希，避免两条文字相同的条目共用一个 hash（酒馆按 hash 删除，会误删另一条）；
// 文本参与哈希，内容一变 hash 就变，旧向量能被识别为过期并删除
function recallHash(it) {
    return getStringHash(it.id + '\u0000' + it.text);
}

// ============ 本地语义召回（自建：插件 API 的 embeddings 生成向量 + 本地余弦，不依赖酒馆向量存储） ============
// 思路：向量不再交给酒馆的 /api/vector/*，而是用已配置的插件 API 的 /embeddings 端点生成向量，
// L2 归一化后以 Float32Array→base64 存进 localStorage（按聊天分空间）；查询时对 query 算向量、与本地缓存算点积（=余弦）。
// 这样语义召回彻底不依赖「酒馆向量存储扩展 / embedding 源」这条脆弱链路，失败面大幅缩小。

const EMBED_BATCH = 16;                // 每批最多 embed 多少条（中转一次塞太多容易超长/限流）
const EMBED_TIMEOUT_MS = 60000;        // 批量入库超时（后台同步，可稍长）
const EMBED_QUERY_TIMEOUT_MS = 15000;  // 查询向量超时（注入正文会阻塞生成，要短）

// OpenAI 兼容的 embeddings 端点（url 可能带 /chat/completions 或裸 /v1）
function embedEndpoint(url) {
    url = String(url || '').trim().replace(/\/+$/, '');
    if (!url) return '';
    if (/\/embeddings$/i.test(url)) return url;
    if (/\/chat\/completions$/i.test(url)) return url.replace(/\/chat\/completions$/i, '/embeddings');
    if (!/\/(v\d+|api)(\/|$)/i.test(url)) {
        return url + '/v1/embeddings';
    }
    return url + '/embeddings';
}

// 语义召回用的 embeddings API 配置（地址/Key/模型）：优先用「向量召回」页单独配的 embedApi（三者全独立，比如记忆走中转、向量走硅基）；
// 没单独配地址则回退到插件 API（老行为：地址/Key 复用，模型名用 embedApi.model 或 embedModel 或插件 API 模型）。
function getEmbedCfg() {
    const root = extension_settings[extensionName] || {};
    // 任务级绑定优先：模型管理页给「向量」任务单独选了模型时，走它（地址/Key/模型三者独立）
    const b = root.taskBindings && root.taskBindings.embedding;
    if (b && b.providerId && b.modelId) {
        const p = findProvider(b.providerId);
        if (p && p.baseUrl) {
            return { url: String(p.embeddingEndpoint || p.baseUrl).trim(), key: String(p.key || '').trim(), model: String(b.modelId).trim() };
        }
    }
    const main = root.api || {};
    const e = root.embedApi || {};
    let model = String(e.model || root.embedModel || '').trim();
    if (!model && main.model && EMBED_HINT.test(main.model)) {
        model = String(main.model).trim();
    }
    if (e.url && String(e.url).trim()) {
        return { url: String(e.url).trim(), key: String(e.key || '').trim(), model };
    }
    return { url: String(main.url || '').trim(), key: String(main.key || '').trim(), model };
}

// 语义召回用的 embeddings 模型名
function embedModelName() {
    return getEmbedCfg().model;
}

// 向量模型签名：embeddings 地址 + 模型名。变了就视为向量空间不兼容 → 全量重建
function embedModelSignature() {
    const c = getEmbedCfg();
    return c.url.replace(/\/+$/, '') + '|' + c.model;
}

// 自建语义召回当前不可用的原因（'' = 可用）。只检查配置；端点的真实可用性在调用失败时报错（带 HTTP 原因）
function embedIssue() {
    const c = getEmbedCfg();
    if (!c.url || !c.model) return '未配置 embeddings（「模型」页给「向量」任务配好提供方+模型；地址 + 模型都要填，绝不回退到聊天 API）';
    return '';
}

// L2 归一化（存前/查前都归一化，余弦相似度 = 点积）
function normalizeVec(v) {
    let norm = 0;
    for (let i = 0; i < v.length; i++) norm += v[i] * v[i];
    norm = Math.sqrt(norm);
    if (norm === 0) return v.slice();
    const out = new Array(v.length);
    for (let i = 0; i < v.length; i++) out[i] = v[i] / norm;
    return out;
}

function dotVec(a, b) {
    let s = 0;
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) s += a[i] * b[i];
    return s;
}

// Float32Array ↔ base64（localStorage 里存紧凑的 float32，别存 JSON 数字串，省 3~4 倍空间）
function vecToB64(v) {
    const f = new Float32Array(v.length);
    for (let i = 0; i < v.length; i++) f[i] = v[i];
    const bytes = new Uint8Array(f.buffer);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
}

function b64ToVec(b64) {
    try {
        if (typeof b64 !== 'string' || !b64) return [];
        const bin = atob(b64);
        if (!bin.length || bin.length % 4 !== 0) return [];
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return Array.from(new Float32Array(bytes.buffer));
    } catch (e) {
        return [];
    }
}

function embedStoreKey(key) {
    return 'serendipity_emb_' + getStringHash(key || currentDataKey() || 'default');
}

// 读本地向量缓存：{ model: 签名, items: Map<hash, { id, text, vec }> }（vec 已 L2 归一化的普通数组）
function loadEmbedStore(key) {
    const store = { model: '', items: new Map() };
    let raw;
    try { raw = localStorage.getItem(embedStoreKey(key)); } catch (e) { return store; }
    if (!raw) return store;
    try {
        const d = JSON.parse(raw);
        store.model = String(d.model || '');
        const items = d.items || {};
        for (const h of Object.keys(items)) {
            const rec = items[h];
            if (!rec || typeof rec.v !== 'string') continue;
            store.items.set(Number(h), { id: rec.id, text: rec.text, vec: b64ToVec(rec.v) });
        }
    } catch (e) {
        console.warn('[Serendipity] 读取本地向量缓存失败，将重建：', e);
    }
    return store;
}

function saveEmbedStore(store, key) {
    const items = {};
    for (const [h, rec] of store.items) items[h] = { id: rec.id, text: rec.text, v: vecToB64(rec.vec) };
    try {
        localStorage.setItem(embedStoreKey(key), JSON.stringify({ model: store.model, items }));
    } catch (e) {
        console.warn('[Serendipity] 保存本地向量缓存空间不足，尝试修剪后重试：', e);
        try {
            const pruned = {};
            const keys = Object.keys(items).slice(-40);
            for (const k of keys) pruned[k] = items[k];
            localStorage.setItem(embedStoreKey(key), JSON.stringify({ model: store.model, items: pruned }));
        } catch (e2) {
            console.warn('[Serendipity] 修剪后仍无法写入本地向量缓存：', e2);
        }
    }
}

function clearEmbedStore(key) {
    try { localStorage.removeItem(embedStoreKey(key)); } catch (e) { /* 忽略 */ }
}

// 调插件 API 的 embeddings 端点，返回与 texts 一一对应的向量数组
async function embedTexts(texts, timeoutMs) {
    const c = getEmbedCfg();
    const headers = { 'Content-Type': 'application/json' };
    if (c.key) headers.Authorization = 'Bearer ' + c.key.trim();
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs || EMBED_TIMEOUT_MS);
    let res;
    try {
        res = await fetch(embedEndpoint(c.url), {
            method: 'POST',
            headers,
            body: JSON.stringify({ model: c.model, input: texts }),
            signal: ctrl.signal,
        });
    } catch (e) {
        if (e && e.name === 'AbortError') throw new Error('embeddings 请求超时');
        throw new Error(safeErrorText(e, c.key) || '网络请求失败');
    } finally {
        clearTimeout(timer);
    }
    if (!res.ok) {
        const t = await res.text().catch(() => '');
        throw new Error('embeddings HTTP ' + res.status + (t ? '：' + safeErrorText(t, c.key).slice(0, 200) : '（常见原因：这个地址/中转不支持 embeddings 端点、或模型不是 embedding 模型——请到「模型」页给「向量」任务配好提供方+模型）'));
    }
    const d = await res.json();
    const data = d && Array.isArray(d.data) ? d.data : null;
    if (!data || !data.length) throw new Error('embeddings 返回为空');
    // 有些中转不保证 data 顺序和 input 一致，按 index 字段重排（OpenAI 规范里每个元素带 index）
    let ordered = data;
    if (data.every(x => x && x.index != null)) ordered = data.slice().sort((a, b) => a.index - b.index);
    const vecs = ordered.map(x => (x && Array.isArray(x.embedding)) ? x.embedding : null);
    if (vecs.some(v => !v)) throw new Error('embeddings 返回格式不是 OpenAI 兼容（缺少 data[].embedding 数组）');
    return vecs;
}

// 用本地缓存对 query 做余弦召回，返回 [{ hash, index, text, score }]（按相似度降序，shape 与酒馆 metadata 兼容）
async function queryLocalVectors(queryText, topK, threshold) {
    const key = currentDataKey();
    if (!key) return [];
    const store = loadEmbedStore(key);
    const sig = embedModelSignature();
    if (!store.items.size || store.model !== sig) return [];
    const qv = await embedTexts([queryText], EMBED_QUERY_TIMEOUT_MS);
    const q = normalizeVec(qv[0]);
    const thr = (threshold != null && !isNaN(threshold)) ? Number(threshold) : 0;
    const scored = [];
    for (const [h, rec] of store.items) {
        const s = dotVec(q, rec.vec);
        if (thr > 0 && s < thr) continue;
        scored.push({ hash: h, index: rec.id, text: rec.text, score: s });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, Math.max(1, topK || 1));
}

// 用本地 store 重建 sr.index 快照（{ id: hash }，供面板显示已索引条数）
function syncIndexSnapshot(sr, store) {
    const items = {};
    for (const [h, rec] of store.items) items[rec.id] = h;
    sr.index.items = items;
    sr.index.model = store.model;
}

// 插件当前用不了的 embedding 源 → 返回原因；可用返回 ''
// （WebLLM / KoboldCpp 需要浏览器端先算好向量再随请求带上，插件走的是纯服务端请求，两者都不支持）
function semanticSourceIssue(vs) {
    if (!vs) return '没有检测到酒馆「向量存储」扩展的设置';
    if (!vs.source) return '酒馆「向量存储」还没选择 embedding 源';
    if (vs.source === 'webllm' || vs.source === 'koboldcpp') {
        return '「' + vectorSourceLabel(vs.source) + '」源需要浏览器端先算好向量，插件暂不支持，请改用其他 embedding 源';
    }
    return '';
}

async function semanticVectorFetch(path, body, timeoutMs) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs || 120000);
    try {
        const resp = await fetch(path, { method: 'POST', headers: getRequestHeaders(), body: JSON.stringify(body), signal: ctrl.signal });
        if (!resp.ok) {
            const t = await resp.text().catch(() => '');
            throw new Error('HTTP ' + resp.status + (t ? '：' + String(t).slice(0, 200) : '（酒馆后台日志里有详细报错，常见原因：embedding 源没填 key / 模型名 / 接口地址）'));
        }
        return resp;
    } catch (e) {
        if (e && e.name === 'AbortError') throw new Error('请求超时');
        throw e;
    } finally {
        clearTimeout(timer);
    }
}

function semanticBody(collectionId, vs, extra) {
    const body = vectorsRequestBody({});
    body.collectionId = collectionId;
    body.source = vs.source;
    return Object.assign(body, extra || {});
}

async function semanticList(collectionId, vs) {
    const resp = await semanticVectorFetch('/api/vector/list', semanticBody(collectionId, vs));
    const data = await resp.json();
    return Array.isArray(data) ? data.map(Number) : [];
}

async function semanticInsert(collectionId, vs, items) {
    await semanticVectorFetch('/api/vector/insert', semanticBody(collectionId, vs, {
        items: items.map(x => ({ hash: x.hash, text: x.text, index: x.index })),
    }));
}

async function semanticDelete(collectionId, vs, hashes) {
    await semanticVectorFetch('/api/vector/delete', semanticBody(collectionId, vs, { hashes: hashes.map(Number) }));
}

// 删除该集合在所有 embedding 源/模型下的向量（酒馆的 purge 本来就是不分源的）
async function semanticPurge(collectionId) {
    await semanticVectorFetch('/api/vector/purge', { collectionId });
}

// 同步状态（只在内存里，用于面板显示与错误提示）
const semanticStatus = { running: false, done: 0, total: 0, error: '', errorKey: '' };
let semanticLastToast = { msg: '', at: 0 };

function semanticReportError(e, context) {
    const msg = (e && e.message) ? e.message : String(e);
    console.error('[Serendipity] 语义' + context + '失败：', e);
    semanticStatus.error = context + '失败：' + msg;
    semanticStatus.errorKey = currentDataKey();
    // 同一条错误 2 分钟内只弹一次，避免每轮都刷屏
    const now = Date.now();
    if (semanticLastToast.msg !== msg || now - semanticLastToast.at > 120000) {
        semanticLastToast = { msg, at: now };
        toastr.warning('语义' + context + '失败：' + msg, 'Serendipity', { timeOut: 8000 });
    }
    renderRecallIndexState();
}

// 同步索引（本地版）：以 buildRecallItems() 的 hash 集合为准，和本地向量缓存对账——过期/多余的删掉、缺的批量 embed 补上，
// 模型签名变了则全量重建。向量全在本浏览器 localStorage，不再走酒馆 /api/vector/*。
// job.rebuild = 先清空缓存再全量重建；job.force = 即使没开启注入也同步
async function syncSemanticIndex(job = {}) {
    const issue = embedIssue();
    if (issue) return 0;
    const sr = settings.semanticRecall;
    if (!sr || (!sr.enabled && !job.force && !job.rebuild)) return 0;
    const key = currentDataKey();
    if (!key) return 0;
    const idx = sr.index;

    const store = loadEmbedStore(key);
    if (job.rebuild) { store.items.clear(); store.model = ''; }

    const want = new Map(); // hash → 条目
    for (const it of buildRecallItems()) {
        const h = recallHash(it);
        if (!want.has(h)) want.set(h, it);
    }

    // 过期/多余的删掉
    for (const h of [...store.items.keys()]) if (!want.has(h)) store.items.delete(h);

    // 模型变了 → 向量空间不兼容，全量重建
    const sig = embedModelSignature();
    if (store.model !== sig) { store.items.clear(); store.model = sig; }

    const present = new Set();
    for (const h of store.items.keys()) if (want.has(h)) present.add(h);
    const missing = [];
    for (const [h, it] of want) if (!store.items.has(h)) missing.push({ h, it });

    semanticStatus.total = want.size;
    semanticStatus.done = present.size;
    try {
        for (let i = 0; i < missing.length; i += EMBED_BATCH) {
            const batch = missing.slice(i, i + EMBED_BATCH);
            const vecs = await embedTexts(batch.map(x => x.it.text));
            vecs.forEach((v, j) => {
                const b = batch[j];
                store.items.set(b.h, { id: b.it.id, text: b.it.text, vec: normalizeVec(v) });
                present.add(b.h);
            });
            semanticStatus.done = present.size;
            saveEmbedStore(store, key);
            if (settings.semanticRecall === sr) renderRecallIndexState();
        }
    } finally {
        // 中途失败也把已完成的部分记下来
        syncIndexSnapshot(sr, store);
        saveEmbedStore(store, key);
        saveSettings();
    }
    if (settings.semanticRecall === sr) renderRecallIndexState();
    return want.size;
}

// 单飞同步：同一时间只跑一个；运行期间再来请求就合并成「跑完再补一轮」，不会丢请求也不会并发
let semanticSyncDone = null;
let semanticSyncPending = null;
function requestSemanticSync(opts = {}) {
    const key = currentDataKey();
    if (semanticSyncDone) {
        const p = semanticSyncPending;
        semanticSyncPending = {
            rebuild: !!(opts.rebuild || (p && p.rebuild)),
            force: !!(opts.force || (p && p.force)),
            key,
        };
        return semanticSyncDone;
    }
    semanticStatus.running = true;
    semanticSyncDone = (async () => {
        let job = { rebuild: !!opts.rebuild, force: !!opts.force };
        let ok = true;
        try {
            while (job) {
                semanticSyncPending = null;
                // 排队期间切到了别的聊天：不要把「重建」套到新聊天上
                if (job.rebuild && job.key && job.key !== currentDataKey()) job = { force: job.force };
                try {
                    await syncSemanticIndex(job);
                    if (semanticStatus.errorKey === currentDataKey()) semanticStatus.error = '';
                } catch (e) {
                    ok = false;
                    semanticReportError(e, job.rebuild ? '重建索引' : '索引同步');
                }
                job = semanticSyncPending;
            }
        } finally {
            semanticStatus.running = false;
            semanticSyncDone = null;
            renderRecallIndexState();
        }
        return ok;
    })();
    return semanticSyncDone;
}

// 清掉某个聊天的向量集合（重置数据时用），排在当前同步之后，避免刚清完又被写回去
function purgeSemanticCollectionLater(collectionId) {
    const run = () => clearEmbedStore(currentDataKey());
    if (semanticSyncDone) semanticSyncDone.then(run); else run();
}

// 近期对话 → 干净文本（去掉 <think> 和 HTML 标签；重新生成/滑动时最后一条是即将被替换的旧回复，不算）
function recentChatTexts(n, genType) {
    if (!Array.isArray(chat)) return [];
    let msgs = chat.filter(m => m && typeof m.mes === 'string' && m.mes.trim() && !isSysMsg(m));
    if ((genType === 'regenerate' || genType === 'swipe') && msgs.length && !msgs[msgs.length - 1].is_user) msgs = msgs.slice(0, -1);
    return msgs.slice(-n).map(m => m.mes
        .replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '')
        .replace(/<[^>]+>/g, '')
        .replace(/\s+/g, ' ')
        .trim()).filter(Boolean);
}

// 最新一条用户消息（关键词通道的查询词；没有用户消息时退回最新一条）
function latestUserText(genType) {
    if (!Array.isArray(chat)) return '';
    let msgs = chat.filter(m => m && typeof m.mes === 'string' && m.mes.trim() && !isSysMsg(m));
    if ((genType === 'regenerate' || genType === 'swipe') && msgs.length && !msgs[msgs.length - 1].is_user) msgs = msgs.slice(0, -1);
    const last = msgs.slice(-2).reverse().find(m => m.is_user) || msgs[msgs.length - 1];
    if (!last) return '';
    const t = last.mes.replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    return t.length > 300 ? t.slice(-300) : t;
}

// ---------------- 关键词通道（与向量并行，纯本地计算，不调接口、不耗 token） ----------------
// 中文取相邻两字、英文/数字取整词；用「稀有度」加权，太常见的词（的、我们、今天…）自动不计分。
// 向量擅长「意思相近」，关键词擅长「人名/地名/物品名」这类字面线索，两路用 RRF 合并。
function lexGrams(text) {
    const grams = new Set();
    const t = String(text || '').toLowerCase();
    for (const run of t.match(/[\u3400-\u9fff]+/g) || []) {
        for (let i = 0; i + 1 < run.length; i++) grams.add(run.slice(i, i + 2));
    }
    for (const w of t.match(/[a-z0-9]{2,}/g) || []) grams.add(w);
    return grams;
}

const lexItemCache = new Map();
function lexItemGrams(it) {
    const hit = lexItemCache.get(it.id);
    if (hit && hit.text === it.text) return hit.grams;
    if (lexItemCache.size > 5000) lexItemCache.clear();
    const grams = lexGrams(it.text);
    lexItemCache.set(it.id, { text: it.text, grams });
    return grams;
}

// 返回 [{ item, conf }]，按关键词相关度从高到低；conf∈(0,1] 表示这次字面命中有多可信
function lexicalRank(queryText, items, limit) {
    const q = lexGrams(queryText);
    const N = items.length;
    if (!q.size || N < 8) return [];
    const docs = items.map(it => ({ it, grams: lexItemGrams(it) }));
    const idf = new Map();
    const maxDf = Math.max(3, N * 0.15);
    for (const g of q) {
        let df = 0;
        for (const d of docs) if (d.grams.has(g)) df++;
        if (df > 0 && df <= maxDf) idf.set(g, Math.log(1 + N / df));
    }
    if (!idf.size) return [];
    const minScore = Math.log(1 + N / Math.max(2, N * 0.05)); // 至少要有「一个足够稀有的词」的分量
    const out = [];
    for (const d of docs) {
        let score = 0;
        for (const [g, w] of idf) if (d.grams.has(g)) score += w;
        if (score < minScore) continue;
        // 查询很短（比如只说了个名字）时，命中即可信；查询长时，要多个线索一起命中才给满分
        const conf = q.size <= 4 ? 1 : Math.min(1, score / (2 * minScore));
        out.push({ item: d.it, score, conf });
    }
    out.sort((a, b) => b.score - a.score);
    return out.slice(0, limit);
}

// RRF：排名越靠前分越高。名次 1 = 20 分（和原先「相似度排序」的量纲一致，后面的重要度/时间加分不用改）
function rrfPoints(rank1) { return 20 * 11 / (10 + rank1); }

// 语义查询词：最近 3 条，总长超限时保留最新的那部分（本地 embedding 模型通常只吃前几百个 token）
function semanticQueryText(genType) {
    const text = recentChatTexts(3, genType).join('\n');
    return text.length > 700 ? text.slice(-700) : text;
}

// 近期对话里被点名的人物实体 id（用于角色加权）
function recentEntityIds() {
    const ids = new Set();
    if (!Array.isArray(chat)) return [...ids];
    const recent = chat.filter(m => m && typeof m.mes === 'string' && !isSysMsg(m)).slice(-8).map(m => m.mes).join('\n');
    for (const e of settings.entities) {
        if (e.name && recent.includes(e.name)) ids.add(e.id);
    }
    return [...ids];
}

let semanticSyncTimer = null;
function scheduleSemanticSync() {
    if (!(settings.semanticRecall && settings.semanticRecall.enabled)) return;
    if (semanticSyncTimer) clearTimeout(semanticSyncTimer);
    semanticSyncTimer = setTimeout(() => {
        semanticSyncTimer = null;
        requestSemanticSync();
    }, 800);
}

// 语义召回 + 加权重排 + 去重 + 注入正文。在每次生成真正组装提示词之前执行（GENERATION_AFTER_COMMANDS，酒馆会等它完成），
// 所以用的是这一轮刚发出的消息，而不是上一轮的
let semanticRecallSeq = 0;
async function runSemanticRecallInjection(genType) {
    const setBlock = (text) => sdSetPrompt('serendipity_semantic_recall', text, extension_prompt_types.IN_PROMPT, 0);
    const sr = settings.semanticRecall;
    if (!sr || !sr.enabled) return;
    if (embedIssue()) return;
    const keyBefore = currentDataKey();
    if (!keyBefore) return;
    const st = settings;
    const seq = ++semanticRecallSeq;
    const queryText = semanticQueryText(genType);
    if (!queryText) { setBlock(''); return; }
    try {
        const meta = await queryLocalVectors(queryText, Math.max(1, Number(sr.queryTopK) || 20), Number(sr.threshold) || 0);
        // 查询期间切换了聊天 / 又有新的召回请求：这次结果作废
        if (currentDataKey() !== keyBefore || settings !== st || seq !== semanticRecallSeq) return;
        const bridge = buildRelativeTimeBridge(recentChatTexts(2, genType).join('\n'));
        const allItems = buildRecallItems();
        const lex = lexicalRank(latestUserText(genType), allItems, Math.max(1, Number(sr.queryTopK) || 20));
        if (!meta.length && !bridge && !lex.length) { setBlock(''); return; }
        const itemMap = {};
        for (const it of allItems) itemMap[it.id] = it;
        const recentEnts = recentEntityIds();
        const curDay = settings.storyDay;
        const base = new Map(); // id -> { item, pts }
        meta.forEach((m, i) => {
            const it = itemMap[m.index];
            // 条目已被删改（向量库还没同步到）→ 丢弃，绝不把已删除/已改写的旧内容注入
            if (!it || Number(m.hash) !== recallHash(it)) return;
            base.set(it.id, { item: it, pts: rrfPoints(i + 1) });
        });
        lex.forEach((x, i) => {
            const cur = base.get(x.item.id);
            const pts = rrfPoints(i + 1) * x.conf;
            if (cur) cur.pts += pts; else base.set(x.item.id, { item: x.item, pts });
        });
        const scored = [];
        for (const { item: it, pts } of base.values()) {
            let score = pts;
            if (it.importance === 'S') score += 4;
            else if (it.importance === 'A') score += 2;
            if (it.day != null && curDay != null) {
                const diff = curDay - it.day;
                if (diff >= 0 && diff <= 2) score += 2;
                else if (diff > 2 && diff <= 6) score += 1;
            }
            if (it.entityRef && recentEnts.includes(it.entityRef)) score += 2;
            if (bridge && it.day != null && bridge.days.has(it.day)) score += 4; // 对话里提到的那一天的资料优先召回
            scored.push({ score, item: it });
        }

        // 去重（同一条 id、正文归一化后一致）+ 取前 topK
        const picked = [];
        const seenId = new Set();
        const seenText = new Set();
        const budget = sr.charBudget != null ? Number(sr.charBudget) : 1500;
        let used = 0;
        for (const x of scored.sort((a, b) => b.score - a.score)) {
            const norm = x.item.body.replace(/\s+/g, '');
            if (seenId.has(x.item.id) || seenText.has(norm)) continue;
            // 字数预算：放不下的长条目跳过、继续试后面更短的；第一条无论多长都保留，保证至少有一条
            if (budget > 0 && picked.length && used + x.item.body.length > budget) continue;
            seenId.add(x.item.id);
            seenText.add(norm);
            picked.push(x);
            used += x.item.body.length;
            if (picked.length >= (Number(sr.topK) || 4)) break;
        }

        if (!picked.length && !bridge) { setBlock(''); return; }
        // 每条 = 【发生时间】+ 类型 + 正文；时间来自结构化元数据，不依赖模型从正文里自己推断
        const lines = picked.map((x, i) => {
            const it = x.item;
            return (i + 1) + '. ' + recallTimeLabel(it) + '\n   ' + (it.tag ? '[' + it.tag + '] ' : '') + it.body;
        });
        const nowLine = curDay != null
            ? '当前剧情时间：第' + curDay + '天' + (settings.storyTime ? ' · ' + settings.storyTime : '') + (settings.storyLocation ? ' · ' + settings.storyLocation : '') + '\n'
            : '';
        const block = '[Serendipity 语义召回]\n'
            + '以下内容均为历史资料，仅用于保持剧情连续。\n'
            + nowLine
            + '重要规则：\n'
            + '1. 每条历史资料的发生时间以前面【】中的标注为准。\n'
            + '2. 历史事件不得因为当前语境而被重新归入今天、昨晚、昨天等时间。\n'
            + '3. 若某条资料标注的是过去的某一天，即使当前剧情已推进到之后的日期，也必须视为那一天发生的事情。\n'
            + '4. 不要把“曾经发生过”理解成“最近发生过”。\n'
            + '5. 若当前剧情没有明确说明某件事再次发生，不得认为它在当前时间重新发生。\n'
            + '6. 标注为【当前状态】的是现状快照，不是某个具体时间发生的事件。\n'
            + '7. 若无法确认某个相对时间（如“昨天”“前天”）对应的具体事件，避免主动补充具体的历史事件。\n'
            + (bridge ? bridge.text + '\n' : '')
            + (lines.length ? '资料：\n' + lines.join('\n') : '');
        setBlock(block);
        if (semanticStatus.errorKey === keyBefore && /召回/.test(semanticStatus.error)) { semanticStatus.error = ''; renderRecallIndexState(); }
    } catch (e) {
        // 召回失败时清掉旧块：宁可这一轮没有召回，也不能带着上一轮的旧资料
        if (seq === semanticRecallSeq && currentDataKey() === keyBefore) setBlock('');
        semanticReportError(e, '召回');
    }
}

// 面板里显示索引状态
function renderRecallIndexState() {
    const el = $('#st-serendipity .st-sd__recall-index-state');
    if (!el.length) return;
    const sr = settings.semanticRecall;
    const issue = embedIssue();
    if (issue) { el.text(issue + '，无法建立索引。'); return; }
    const n = (sr && sr.index && sr.index.items) ? Object.keys(sr.index.items).length : 0;
    let text;
    if (semanticStatus.running) text = '正在同步索引…' + (semanticStatus.total ? '（' + semanticStatus.done + ' / ' + semanticStatus.total + '）' : '');
    else if (!sr.enabled) text = '注入关闭中，开启后自动建索引。';
    else text = '已索引 ' + n + ' 条（embeddings：' + escapeHtml(embedModelName()) + '）';
    if (!semanticStatus.running && semanticStatus.error && semanticStatus.errorKey === currentDataKey()) text += ' ⚠ ' + semanticStatus.error;
    el.text(text);
}

// ---------------- 时间轴 UI ----------------
// 当前锚点 + 时间线列表（已过X天 / 第X天·年月日几时几分·地点 / 重要事情，不断叠加，可编辑/删除）
let timelineEditingId = null;

// 时间轴批量选择：选中的记录 id（只在内存里，刷新即清空）
const timelineSelected = new Set();
const tlDayKey = (e) => (e && e.day != null ? String(e.day) : 'none');
function timelineBatchHtml() {
    if (!timelineSelected.size) return '';
    return '<div class="st-sd__tl-batch">'
        + '<span>已选 ' + timelineSelected.size + ' 条</span>'
        + '<button type="button" class="st-sd__mbtn st-sd__tl-sel-del">删除所选</button>'
        + '<span class="st-sd__tl-batch-move">移到第 <input type="number" class="st-sd__tl-move-to" min="0" step="1"> 天 <button type="button" class="st-sd__mbtn st-sd__tl-sel-move">移动</button></span>'
        + '<button type="button" class="st-sd__mbtn st-sd__tl-sel-clear">清空选择</button>'
        + '</div>';
}
function renderTimeAxis() {
    const cur = $('#st-serendipity .st-sd__axis-current');
    if (cur.length) {
        const parts = [];
        if (settings.storyTime) parts.push('<span class="st-sd__axis-clock">' + escapeHtml(settings.storyTime) + '</span>');
        if (settings.storyLocation) parts.push('<span class="st-sd__axis-place">' + escapeHtml(settings.storyLocation) + '</span>');
        cur.html(settings.storyDay != null
            ? '<strong>第 ' + settings.storyDay + ' 天</strong><em>DAY ' + String(settings.storyDay).padStart(3, '0') + '</em>' + parts.join('')
            : '<strong class="is-empty">尚未开始</strong><em>等待首次总结</em>');
    }
    const list = $('#st-serendipity .st-sd__axis-list');
    if (list.length) {
        const entries = settings.timeline.slice().sort((a, b) =>
            (a.day == null ? 1 : 0) - (b.day == null ? 1 : 0) || (a.day || 0) - (b.day || 0)
        );
        if (!entries.length) {
            list.html(sdSec('02', '时间线', '0 幕') + '<div class="st-sd__floor-empty">暂无时间线。总结后会自动按天叠加场景（第几天 / 几时几分 / 地点 / 发生了什么）。</div>');
        } else {
            const itemHtml = (e) => {
                if (e.id === timelineEditingId) {
                    return '<div class="st-sd__tl-item st-sd__tl-item--edit" data-id="' + e.id + '">'
                        + '<div class="st-sd__tl-edit-row">'
                        + '<input type="number" class="st-sd__tl-e-day" placeholder="第几天" min="0" value="' + (e.day != null ? e.day : '') + '">'
                        + '<input type="text" class="st-sd__tl-e-time" placeholder="年月日几时几分" value="' + escapeHtml(e.time) + '">'
                        + '<input type="text" class="st-sd__tl-e-loc" placeholder="地点" value="' + escapeHtml(e.location) + '">'
                        + '</div>'
                        + '<input type="text" class="st-sd__tl-e-event" placeholder="重要事情" value="' + escapeHtml(e.event) + '">'
                        + '<div class="st-sd__tl-edit-actions"><button type="button" class="st-sd__tl-save" data-id="' + e.id + '">保存</button><button type="button" class="st-sd__tl-cancel">取消</button></div>'
                        + '</div>';
                }
                return '<div class="st-sd__tl-item" data-id="' + e.id + '">'
                    + '<div class="st-sd__tl-head">'
                    + '<input type="checkbox" class="st-sd__tl-check" data-id="' + e.id + '"' + (timelineSelected.has(e.id) ? ' checked' : '') + ' title="选中以批量删除或移动">'
                    + '<span class="st-sd__tl-time">' + (e.time ? escapeHtml(e.time) : '—') + '</span>'
                    + (e.location ? '<span class="st-sd__tl-loc">' + escapeHtml(e.location) + '</span>' : '')
                    + '<span class="st-sd__memory-actions"><button type="button" class="st-sd__tl-edit" data-id="' + e.id + '">编辑</button><button type="button" class="st-sd__tl-del" data-id="' + e.id + '">删除</button></span>'
                    + '</div>'
                    + (e.event ? '<div class="st-sd__tl-event">' + escapeHtml(e.event) + '</div>' : '')
                    + '</div>';
            };
            // 按天分组：每天一个大字节点，当天各幕挂在下面
            const groups = [];
            for (const e of entries) {
                const key = e.day != null ? e.day : null;
                const g = groups[groups.length - 1];
                if (g && g.day === key) g.items.push(e); else groups.push({ day: key, items: [e] });
            }
            const html = groups.map(g => {
                const now = g.day != null && g.day === settings.storyDay;
                const key = 'day-' + (g.day != null ? g.day : 'none');
                const head = '<span class="st-sd__rail-node"></span>'
                    + '<strong>' + (g.day != null ? '第 ' + g.day + ' 天' : '未定日') + '</strong>'
                    + '<em>' + (g.day != null ? 'DAY ' + String(g.day).padStart(3, '0') : 'DAY ???') + (now ? ' · NOW' : '') + '</em>'
                    + '<i></i><span>' + g.items.length + ' 幕</span>';
                const dk = tlDayKey({ day: g.day });
                const dayAct = '<div class="st-sd__tl-dayact">'
                    + '<button type="button" class="st-sd__mbtn st-sd__tl-day-all" data-day="' + dk + '">全选本天</button>'
                    + '<button type="button" class="st-sd__mbtn st-sd__tl-day-del" data-day="' + dk + '">删除本天</button></div>';
                return '<div class="st-sd__rail-group' + (now ? ' is-now' : '') + '">'
                    + sdFold(key, '<div class="st-sd__rail-day">' + head + '</div>', dayAct + g.items.map(itemHtml).join(''), now)
                    + '</div>';
            }).join('');
            for (const id of [...timelineSelected]) if (!settings.timeline.some(e => e.id === id)) timelineSelected.delete(id);
            list.html(sdSec('02', '时间线', entries.length + ' 幕 · ' + groups.length + ' 天')
                + '<div class="st-sd__tl-tools"><button type="button" class="st-sd__mbtn st-sd__tl-recalc" title="用每条的日期（X 月 X 日）重新算天数，1 月 1 日为第一天">按日期重算天数</button></div>'
                + sdSearchBox('tl', '搜索时间线（天数 / 地点 / 事件）')
                + timelineBatchHtml()
                + '<div class="st-sd__rail" data-scope="tl">' + html + '</div>');
        }
    }
    renderRelativeHints();
}

// 检测最新一条 AI 回复里的相对时间词（昨天/前天…），换算成第X天供用户核对
function detectRelativeTimeHints() {
    const hints = [];
    if (!Array.isArray(chat) || !chat.length) return hints;
    const last = chat[chat.length - 1];
    if (!last || last.is_user || last.is_system || typeof last.mes !== 'string') return hints;
    const text = last.mes;
    const currentDay = settings.storyDay;
    for (const [word, offset] of Object.entries(RELATIVE_DAYS)) {
        if (!text.includes(word)) continue;
        hints.push({ word, offset, implied: currentDay != null ? '第' + (currentDay + offset) + '天' : '' });
    }
    return hints;
}

function renderRelativeHints() {
    const box = $('#st-serendipity .st-sd__axis-hints');
    if (!box.length) return;
    const hints = detectRelativeTimeHints();
    if (!hints.length) { box.html(''); return; }
    box.html(hints.map(h =>
        '<div class="st-sd__axis-hint">⚠ 本段使用了「' + escapeHtml(h.word) + '」' + (h.implied ? '（约等于 ' + h.implied + '）' : '') + '，请核对是否与时间轴一致</div>'
    ).join(''));
}

// 世界状态（列表格式，按类别分组展示）
let worldEditingId = null; // 当前编辑中的世界状态条目 id
let npcEditingId = null; // 当前编辑中的人物档案 id

// 统一「待核对」徽标（复用归档的 amber 样式）：结构化状态来源失效后可见、可人工复核
function staleBadge(flag) {
    return flag ? '<span class="st-sd__compress-review">⚠ 待核对</span>' : '';
}

function renderWorldState() {
    const list = $('#st-serendipity .st-sd__world-list');
    if (!list.length) return;
    $('#st-serendipity .st-sd__world-count').text(settings.worldState.length + ' 项');
    if (!settings.worldState.length) {
        list.html('<div class="st-sd__floor-empty">暂无物品或日程。总结后会自动提取，也可以在上方手动添加。</div>');
        return;
    }
    let html = '';
    for (const cat of WORLD_CATS) {
        const items = settings.worldState.filter(e => e.cat === cat);
        if (!items.length) continue;
        const wTitle = '<div class="st-sd__world-cat-title"><span>' + escapeHtml(cat) + '</span><em>' + items.length + '</em></div>';
        const wBody = items.map(e => {
            if (e.id === worldEditingId) {
                return '<div class="st-sd__world-item is-editing" data-id="' + e.id + '">'
                    + '<input type="text" class="st-sd__world-edit-text" value="' + escapeHtml(e.text) + '">'
                    + '<span class="st-sd__memory-actions"><button type="button" class="st-sd__world-save" data-id="' + e.id + '">保存</button><button type="button" class="st-sd__world-cancel">取消</button></span>'
                    + '</div>';
            }
            return '<div class="st-sd__world-item" data-id="' + e.id + '">'
                + '<span class="st-sd__world-item-text">' + escapeHtml(e.text) + '</span>'
                + staleBadge(e.needsReview)
                + '<span class="st-sd__memory-actions"><button type="button" class="st-sd__world-edit" data-id="' + e.id + '">编辑</button><button type="button" class="st-sd__world-del" data-id="' + e.id + '">删除</button></span>'
                + '</div>';
        }).join('');
        html += sdFold('world-' + cat, wTitle, wBody, true);
    }
    list.html(html);
}

// 人物线稿印章：双圈 + 名字首字 + 按名字哈希出的刻度（每个人都不一样）
function npcSigil(n) {
    const h = sdHash((n.name || '') + '|' + (n.id || ''));
    const k = 5 + (h % 6), off = (h >>> 4) % 360;
    let ticks = '';
    for (let i = 0; i < k; i++) {
        const a = (off + i * 360 / k) * Math.PI / 180;
        ticks += 'M' + (22 + Math.cos(a) * 17).toFixed(1) + ' ' + (22 + Math.sin(a) * 17).toFixed(1) + 'L' + (22 + Math.cos(a) * 21).toFixed(1) + ' ' + (22 + Math.sin(a) * 21).toFixed(1);
    }
    const ch = Array.from(String(n.name || '?'))[0] || '?';
    return '<svg class="st-sd__npc-sigil" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="21"/><circle class="soft" cx="22" cy="22" r="15.5"/><path d="' + ticks + '"/><text x="22" y="27" text-anchor="middle">' + escapeHtml(ch) + '</text></svg>';
}

// 角色实体（卡片：印章 / 姓名 / 年龄 · 身份域 / 简介 / 状态清单）
function renderNpcs() {
    const list = $('#st-serendipity .st-sd__npc-list');
    if (!list.length) return;
    $('#st-serendipity .st-sd__npc-auto').prop('checked', !!settings.autoRegisterEntities);
    $('#st-serendipity .st-sd__npc-count').text(settings.entities.length + ' 人');
    if (!settings.entities.length) {
        list.html('<div class="st-sd__floor-empty">暂无人物档案。总结时会自动登记在场人物，也可以在下方「登记新人物」手动添加。</div>');
        return;
    }
    list.html(sdSearchBox('npc', '搜索人物（姓名 / 身份 / 简介 / 状态）') + '<div class="st-sd__npc-list-inner" data-scope="npc">' + settings.entities.map(n => {
        if (n.id === npcEditingId) {
            return '<div class="st-sd__npc-item is-editing" data-id="' + n.id + '">'
                + '<input type="text" class="st-sd__npc-e-name" value="' + escapeHtml(n.name) + '" placeholder="姓名">'
                + '<input type="text" class="st-sd__npc-e-world" value="' + escapeHtml(n.world) + '" placeholder="世界/平行世界">'
                + '<input type="text" class="st-sd__npc-e-timeline" value="' + escapeHtml(n.timeline) + '" placeholder="时间线/前世今生">'
                + '<input type="text" class="st-sd__npc-e-identity" value="' + escapeHtml(n.identity) + '" placeholder="身份/职业">'
                + '<input type="text" class="st-sd__npc-e-age" value="' + escapeHtml(n.age) + '" placeholder="年龄">'
                + '<input type="text" class="st-sd__npc-e-note" value="' + escapeHtml(n.note) + '" placeholder="简介">'
                + '<input type="text" class="st-sd__npc-e-body" value="' + escapeHtml(n.body) + '" placeholder="身体（受伤/中毒/健康…）">'
                + '<input type="text" class="st-sd__npc-e-mind" value="' + escapeHtml(n.mind) + '" placeholder="心理（焦虑/放松…）">'
                + '<input type="text" class="st-sd__npc-e-goal" value="' + escapeHtml(n.goal) + '" placeholder="目标">'
                + '<input type="text" class="st-sd__npc-e-secret" value="' + escapeHtml(n.secret) + '" placeholder="秘密">'
                + '<input type="text" class="st-sd__npc-e-promise" value="' + escapeHtml(n.promise) + '" placeholder="承诺">'
                + '<span class="st-sd__memory-actions"><button type="button" class="st-sd__npc-save" data-id="' + n.id + '">保存</button><button type="button" class="st-sd__npc-cancel">取消</button></span>'
                + '</div>';
        }
        const domain = entityDomain(n);
        const rows = [['身体', n.body], ['心理', n.mind], ['目标', n.goal], ['秘密', n.secret], ['承诺', n.promise]]
            .filter(x => x[1])
            .map(x => '<dt>' + x[0] + '</dt><dd' + (x[0] === '秘密' ? ' class="is-secret"' : '') + '>' + escapeHtml(x[1]) + '</dd>')
            .join('');
        const meta = [n.age ? escapeHtml(n.age) + ' 岁' : '', domain ? escapeHtml(domain) : ''].filter(Boolean).join(' · ');
        const npcHead = '<div class="st-sd__npc-top">' + npcSigil(n)
            + '<div class="st-sd__npc-id"><div class="st-sd__npc-cname">' + escapeHtml(n.name) + staleBadge(n.needsReview) + '</div>'
            + (meta ? '<div class="st-sd__npc-meta">' + meta + '</div>' : '') + '</div>'
            + '<span class="st-sd__memory-actions"><button type="button" class="st-sd__npc-edit" data-id="' + n.id + '">编辑</button><button type="button" class="st-sd__npc-del" data-id="' + n.id + '">删除</button></span>'
            + '</div>';
        const npcBody = (n.note ? '<div class="st-sd__npc-cnote">' + escapeHtml(n.note) + '</div>' : '')
            + (rows ? '<dl class="st-sd__npc-dl">' + rows + '</dl>' : '');
        return '<div class="st-sd__npc-item" data-id="' + n.id + '">' + sdFold('npc-' + n.id, npcHead, npcBody, false) + '</div>';
    }).join('') + '</div>');
}

// 待人工确认的同名角色归属（列表：每个待确认项列出候选实体 + 「新建独立」）
function renderPendingAssignments() {
    const box = $('#st-serendipity .st-sd__pending');
    if (!box.length) return;
    const pend = settings.pendingEntityAssignments;
    if (!pend.length) { box.html(''); return; }
    box.html(pend.map(p => {
        const domainParts = [p.world, p.timeline, p.identity].filter(Boolean);
        const domainText = domainParts.length ? domainParts.join('·') : '未给出身份域';
        const candBtns = p.candidates.map(cid => {
            const e = settings.entities.find(x => x.id === cid);
            if (!e) return '';
            const ed = entityDomain(e);
            const label = e.name + (ed ? '（' + ed + '）' : '（无身份域）');
            return '<button type="button" class="st-sd__pend-merge" data-id="' + escapeHtml(p.id) + '" data-cid="' + escapeHtml(cid) + '">归到 ' + escapeHtml(label) + '</button>';
        }).join('');
        return '<div class="st-sd__pend-item" data-id="' + escapeHtml(p.id) + '">'
            + '<div class="st-sd__pend-head"><b>待确认</b>同名角色「' + escapeHtml(p.name) + '」该归给谁？<span class="st-sd__pend-domain">' + escapeHtml(domainText) + '</span></div>'
            + '<div class="st-sd__pend-actions">' + candBtns
            + '<button type="button" class="st-sd__pend-new" data-id="' + escapeHtml(p.id) + '">新建独立实体</button>'
            + '<button type="button" class="st-sd__pend-skip" data-id="' + escapeHtml(p.id) + '">忽略</button>'
            + '</div>'
            + '</div>';
    }).join(''));
}

// 「人物」页统一渲染：人物档案 + 关系线 + 物品/日程
function renderPeople() {
    renderNpcs();
    renderAliases();
    renderPendingAssignments();
    renderRelationship();
    renderWorldState();
}

// 别名表（人物页）：摘要模型识别出的「外号 → 正式名」，可删除或手动添加
function renderAliases() {
    const el = $('#st-serendipity .st-sd__alias-box');
    if (!el.length) return;
    const map = settings.aliases || {};
    const rows = Object.keys(map).map(a => '<div class="st-sd__mrow"><div class="st-sd__mrow-main">'
        + '<span class="st-sd__mrow-name">' + escapeHtml(a) + '</span><span class="st-sd__mrow-src"> → ' + escapeHtml(map[a]) + '</span></div>'
        + '<div class="st-sd__mrow-actions"><button type="button" class="st-sd__mbtn st-sd__alias-del" data-alias="' + escapeHtml(a) + '">删除</button></div></div>').join('');
    el.html(sdSec('', '别名', Object.keys(map).length + ' 条')
        + '<div class="st-sd__hint">摘要模型根据原文识别（如「沈导 → 沈星辞」），这里可以修改。改动只影响之后的总结；已有的同名人物可以用「一键校准」合并。</div>'
        + (rows || '<div class="st-sd__floor-empty">暂无别名。</div>')
        + '<div class="st-sd__add-row"><input type="text" class="st-sd__alias-a" placeholder="别名（如 沈导）"><input type="text" class="st-sd__alias-b" placeholder="正式名（如 沈星辞）"><button type="button" class="st-sd__mbtn st-sd__alias-add">添加</button></div>');
}
// 刷新关系线建立区的人物下拉（「你」+ 所有角色实体）
function renderRelSelects() {
    const opts = ['<option value="你">你</option>']
        .concat(settings.entities.slice().sort((x, y) => x.name.localeCompare(y.name, 'zh')).map(e => {
            const domain = entityDomain(e);
            const label = e.name + (domain ? '（' + domain + '）' : '');
            return '<option value="@' + e.id + '">' + escapeHtml(label) + '</option>';
        }));
    const html = opts.join('');
    $('#st-serendipity .st-sd__rel-a').html(html);
    $('#st-serendipity .st-sd__rel-b').html(html);
}

// 情感线 / 关系轨迹（列表：每条线一张卡片，含当前关系 + 历史轨迹）
function renderRelationship() {
    const list = $('#st-serendipity .st-sd__rel-list');
    if (!list.length) return;
    renderRelSelects();
    $('#st-serendipity .st-sd__rel-count').text(settings.relationshipLines.length + ' 条');
    if (!settings.relationshipLines.length) {
        list.html('<div class="st-sd__floor-empty">暂无关系线。总结发现人物关系变化时会自动建立，也可以在下方「建立关系线」手动建立。</div>');
        return;
    }
    const affClass = v => {
        const n = parseInt(String(v).replace(/[＋]/g, '+').replace(/[－−–]/g, '-'), 10);
        return isNaN(n) || n === 0 ? '' : (n > 0 ? ' st-sd__rel-chip--pos' : ' st-sd__rel-chip--neg');
    };
    let html = '';
    for (const l of settings.relationshipLines) {
        const hist = l.history.slice().sort((a, b) => (a.day == null ? 1 : 0) - (b.day == null ? 1 : 0) || (a.day || 0) - (b.day || 0));
        const relHeadHtml = '<div class="st-sd__rel-head">'
            + '<span class="st-sd__rel-pair"><span>' + escapeHtml(resolveEntityRef(l.a).display) + '</span><svg class="st-sd__rel-arrow" viewBox="0 0 44 10" aria-hidden="true"><circle cx="3" cy="5" r="2.2"/><path d="M6 5h36M37 1.5l5 3.5-5 3.5"/></svg><span>' + escapeHtml(resolveEntityRef(l.b).display) + '</span></span>'
            + staleBadge(l.needsReview)
            + '<button type="button" class="st-sd__rel-del" data-id="' + l.id + '">删除</button>'
            + '</div>';
        let relBody = '<div class="st-sd__rel-chips">'
            + '<span class="st-sd__rel-chip"><em>关系</em>' + escapeHtml(lineRelationText(l)) + '</span>'
            + (l.current.affection ? '<span class="st-sd__rel-chip' + affClass(l.current.affection) + '"><em>好感</em>' + escapeHtml(l.current.affection) + '</span>' : '')
            + (l.current.attitude ? '<span class="st-sd__rel-chip"><em>态度</em>' + escapeHtml(l.current.attitude) + '</span>' : '')
            + '</div>';
        if (hist.length) {
            relBody += '<div class="st-sd__rel-hist">';
            for (const h of hist) {
                const day = h.day != null ? 'DAY ' + String(h.day).padStart(3, '0') : 'DAY ???';
                const reason = h.reason + (h.event ? (h.reason ? ' · ' : '') + '「' + h.event + '」' : '');
                relBody += '<div class="st-sd__rel-row">'
                    + '<div class="st-sd__rel-row-top">'
                    + '<span class="st-sd__rel-day">' + day + '</span>'
                    + '<span class="st-sd__rel-to">' + escapeHtml(h.to || h.change || '变化') + '</span>'
                    + staleBadge(h.needsReview)
                    + (h.affection ? '<span class="st-sd__rel-delta' + affClass(h.affection) + '">' + escapeHtml(h.affection) + '</span>' : '')
                    + '<button type="button" class="st-sd__rel-row-del" data-id="' + h.id + '">删除</button>'
                    + '</div>'
                    + (reason ? '<div class="st-sd__rel-reason">' + escapeHtml(reason) + '</div>' : '')
                    + '</div>';
            }
            relBody += '</div>';
        }
        relBody += '<div class="st-sd__rel-addhist">'
            + '<input type="text" class="st-sd__rel-hist-input" placeholder="补记一条变化（如：确认恋爱关系 / 因误会疏远）">'
            + '<button type="button" class="st-sd__rel-hist-add" data-id="' + l.id + '">补记</button>'
            + '</div>';
        html += '<div class="st-sd__rel-item" data-id="' + l.id + '">' + sdFold('rel-' + l.id, relHeadHtml, relBody, true) + '</div>';
    }
    list.html(sdSearchBox('rel', '搜索关系（人物 / 关系 / 变化原因）') + '<div class="st-sd__rel-list-inner" data-scope="rel">' + html + '</div>');
}

// 导出全部记忆为 txt 文件
function exportMemories() {
    const lines = ['Serendipity 剧情记忆·时间线·人物·世界状态导出', '导出时间：' + fmtTime(Date.now()), ''];

    const tier = (title, arr) => {
        if (!arr.length) return;
        lines.push('========== ' + title + ' ==========');
        for (const m of arr) {
            const impTag = m.importance === 'S' ? '[S·不能忘] ' : m.importance === 'A' ? '[A·重要] ' : '';
            const ent = settings.entities.find(e => e.id === m.entityRef);
            const entTag = ent ? '[关于 ' + ent.name + '] ' : '';
            lines.push(entTag + impTag + '[' + fmtTime(m.time) + ']');
            lines.push(m.text);
            lines.push('');
        }
    };
    // 永不遗忘 / 剧情历史 / 分层概要 / 日记
    const section = (title, rows) => { if (!rows.length) return; lines.push('========== ' + title + ' =========='); for (const r of rows) { lines.push(r); lines.push(''); } };
    section('永不遗忘', (settings.pinnedFacts || []).map(p => (p.day != null ? '[第' + p.day + '天] ' : '') + p.text));
    section('剧情历史', (settings.charHistory || []).filter(h => h && h.text).slice().sort((a, b) => (a.from == null ? 1e9 : a.from) - (b.from == null ? 1e9 : b.from))
        .map(h => '[' + (h.from == null ? '手动补记' : '第' + h.from + '–' + h.to + '楼') + (h.day != null ? ' · 第' + h.day + '天' : '') + ']\n' + h.text));
    section('分层概要', (settings.charChapters || []).slice().sort((a, b) => a.from - b.from || b.level - a.level)
        .map(c => '[' + (HIST_LEVEL_NAMES[c.level] || '章') + ' · 第' + c.from + '–' + c.to + '楼]\n' + c.text));
    section('日记', (settings.diary || []).slice().sort((a, b) => (a.day || 0) - (b.day || 0)).map(d => '[第' + d.day + '天]\n' + d.text));
    tier('永久记忆（旧版数据）', settings.permanentMemories || []);

    // 时间线
    lines.push('========== 时间线 ==========');
    const tl = settings.timeline.slice().sort((a, b) =>
        (a.day == null ? 1 : 0) - (b.day == null ? 1 : 0) || (a.day || 0) - (b.day || 0)
    );
    if (tl.length) {
        for (const e of tl) {
            const day = e.day != null ? '第' + e.day + '天' : '—';
            lines.push(day + (e.time ? ' · ' + e.time : '') + (e.location ? ' · ' + e.location : ''));
            if (e.event) lines.push('    ' + e.event);
            lines.push('');
        }
    } else {
        lines.push('（暂无）');
        lines.push('');
    }

    // 人物档案（角色实体）
    lines.push('========== 人物档案 ==========');
    if (settings.entities.length) {
        for (const n of settings.entities) {
            const domain = entityDomain(n);
            lines.push(n.name + (domain ? '（' + domain + '）' : '') + (n.age ? '（' + n.age + '岁）' : '') + (n.note ? ' · ' + n.note : '')
                + (n.body ? ' · 身体：' + n.body : '') + (n.mind ? ' · 心理：' + n.mind : '')
                + (n.goal ? ' · 目标：' + n.goal : '') + (n.secret ? ' · 秘密：' + n.secret : '') + (n.promise ? ' · 承诺：' + n.promise : ''));
        }
    } else {
        lines.push('（暂无）');
    }

    // 世界状态
    lines.push('');
    lines.push('========== 世界状态 ==========');
    if (settings.worldState.length) {
        for (const cat of WORLD_CATS) {
            const items = settings.worldState.filter(e => e.cat === cat);
            if (!items.length) continue;
            lines.push(cat + '：' + items.map(e => e.text).join('、'));
        }
    } else {
        lines.push('（暂无）');
    }

    // 情感线 / 关系轨迹
    lines.push('');
    lines.push('========== 情感线 / 关系轨迹 ==========');
    if (settings.relationshipLines.length) {
        for (const l of settings.relationshipLines) {
            lines.push(resolveEntityRef(l.a).display + ' → ' + resolveEntityRef(l.b).display + '：关系 ' + lineRelationText(l)
                + (l.current.affection ? '，好感 ' + l.current.affection : '')
                + (l.current.attitude ? '，态度 ' + l.current.attitude : ''));
            const hist = l.history.slice().sort((a, b) => (a.day == null ? 1 : 0) - (b.day == null ? 1 : 0) || (a.day || 0) - (b.day || 0));
            for (const h of hist) {
                const day = h.day != null ? '第' + h.day + '天' : '—';
                lines.push('  ' + day + '  ' + (h.to || h.change || '变化')
                    + (h.reason ? '（' + h.reason + '）' : '')
                    + (h.event ? '「' + h.event + '」' : ''));
            }
            lines.push('');
        }
    } else {
        lines.push('（暂无）');
    }

    // 伏笔/未完成事项
    lines.push('');
    lines.push('========== 伏笔 / 未完成事项 ==========');
    if (settings.foreshadows.length) {
        for (const f of settings.foreshadows) {
            lines.push('[' + f.status + '] ' + f.title + (f.note ? '（' + f.note + '）' : ''));
        }
    } else {
        lines.push('（暂无）');
    }

    // 剧情一致性检查
    lines.push('');
    lines.push('========== 剧情一致性检查 ==========');
    if (settings.checks.length) {
        for (const c of settings.checks) {
            lines.push('⚠ [' + (CHECK_TYPE_LABELS[c.type] || '其他') + '] ' + c.text);
        }
    } else {
        lines.push('（无冲突）');
    }

    const content = '﻿' + lines.join('\n'); // BOM，避免记事本中文乱码
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'serendipity-export-' + new Date().toISOString().slice(0, 10) + '.txt';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// 手动补记一条剧情历史：不等自动总结，直接把手写的设定/事件写进 char history（模型每轮当历史读）
function addManualNote() {
    activateCharacter();
    const input = $('#st-serendipity .st-sd__note-input');
    if (!input.length) return;
    const text = input.val().trim();
    if (!text) { toastr.warning('先写点内容再补记'); return; }
    // 手动补记也写进 char history（与每 100 层区间摘要同一条历史，模型每轮读到）；from/to 为空表示手工补记
    settings.charHistory.push({
        id: uid(), at: Date.now(),
        from: null, to: null, day: settings.storyDay, text,
        characterId: currentCharKey(), chatId: currentChatId(),
    });
    saveSettings();
    updatePromptInjection();
    renderSummaryStatus();
    input.val('');
    toastr.success('已补记一条剧情历史');
}

// 一键清空当前角色数据（二次确认），重开这个角色时插件就是干净的一套
function resetCurrentChar() {
    activateCharacter();
    const name = activeChar || '当前角色';
    if (!confirm('确定清空「' + name + '」的全部 Serendipity 数据吗？这个聊天的记忆、时间轴、人物、世界状态等都会被清空，且不可撤销（屏蔽词和指令是全局/角色级设置，不受影响）。')) return;
    const keepWorldBook = settings.worldBook;
    const hadIndex = !!(settings.semanticRecall && (settings.semanticRecall.enabled || Object.keys(settings.semanticRecall.index.items).length));
    Object.assign(settings, freshCharSettings());
    settings.worldBook = keepWorldBook; // 保留用户选择的世界书，方便下次直接注入
    saveSettings();
    if (hadIndex) purgeSemanticCollectionLater();
    sdSetPrompt('serendipity_semantic_recall', '', extension_prompt_types.IN_PROMPT, 0);
    updatePromptInjection();
    renderMemories();
    renderTimeAxis();
    renderPeople();
    renderBlockedWords();
    renderInstructions();
    renderForeshadows();
    renderStorylines();
    renderChecks();
    toastr.success('已清空「' + name + '」的 Serendipity 数据');
}

// ---------------- 屏蔽词功能 ----------------
const CENSOR_EXCLUDE = 'script, style, textarea, input, select, option, #st-serendipity, .st-sd, [contenteditable]';

let censorRegexCache = { key: '', re: null, test: null };
function censorRegex() {
    const words = censorOn() ? blockedWordList().filter(Boolean) : [];
    if (!words.length) return null;
    const key = words.join('\u0000');
    if (censorRegexCache.key !== key) {
        const src = [...words].sort((a, b) => b.length - a.length).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
        censorRegexCache = { key, re: new RegExp(src, 'g'), test: new RegExp(src) };
    }
    return censorRegexCache;
}
function censorText(text) {
    const c = censorRegex();
    return c ? text.replace(c.re, '') : text;
}

function censorTextInNode(node) {
    if (!censorRegex()) return;
    if (node.nodeType === 3) { // 文本节点
        const v = node.nodeValue;
        if (!v) return;
        const nv = censorText(v);
        if (nv !== v) node.nodeValue = nv;
        return;
    }
    if (node.nodeType !== 1) return; // 元素
    if (node.matches && node.matches(CENSOR_EXCLUDE)) return;
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, {
        acceptNode(n) {
            const p = n.parentElement;
            if (!p || (p.closest && p.closest(CENSOR_EXCLUDE))) return NodeFilter.FILTER_REJECT;
            if (!n.nodeValue) return NodeFilter.FILTER_REJECT;
            return censorRegex().test.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
        },
    });
    let n;
    while ((n = walker.nextNode())) {
        n.nodeValue = censorText(n.nodeValue);
    }
}

function applyCensorAll() {
    syncCensorObserver();
    if (!censorRegex()) return;
    censorTextInNode(document.body);
}

// 观察器只在「屏蔽开启且有屏蔽词」时运行；变动先攒起来，下一帧统一处理（流式输出时不会每个字都扫一遍）
let censorObserver = null;
let censorPending = new Set();
let censorRaf = 0;
function flushCensor() {
    censorRaf = 0;
    const nodes = censorPending;
    censorPending = new Set();
    if (!censorRegex()) return;
    for (const n of nodes) {
        if (n.isConnected) censorTextInNode(n);
    }
    if (censorObserver) censorObserver.takeRecords(); // 丢弃我们自己改文本产生的变动
}
function syncCensorObserver() {
    const need = !!censorRegex();
    if (need && !censorObserver) {
        censorObserver = new MutationObserver((mutations) => {
            for (const m of mutations) {
                if (m.type === 'characterData') censorPending.add(m.target);
                else for (const node of m.addedNodes) censorPending.add(node);
            }
            if (!censorRaf) censorRaf = requestAnimationFrame(flushCensor);
        });
        censorObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
    } else if (!need && censorObserver) {
        censorObserver.disconnect();
        censorObserver = null;
        censorPending.clear();
        if (censorRaf) { cancelAnimationFrame(censorRaf); censorRaf = 0; }
    }
}

function renderBlockedWords() {
    const list = $('#st-serendipity .st-sd__word-list');
    if (!list.length) return;
    const words = blockedWordList();
    $('#st-serendipity .st-sd__word-count').text(words.length + ' 个 · ' + (censorOn() ? '已启用' : '已关闭'));
    list.toggleClass('is-off', !censorOn());
    if (!words.length) {
        list.html('<div class="st-sd__floor-empty">还没有屏蔽词。在上面输入一个词点「添加」。</div>');
        return;
    }
    const items = words.map(w =>
        `<span class="st-sd__word"><span class="st-sd__word-text">${escapeHtml(w)}</span><button type="button" class="st-sd__word-del" data-word="${escapeHtml(w)}" title="移除" aria-label="移除"><svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1 1l8 8M9 1L1 9"/></svg></button></span>`
    ).join('');
    list.html(items);
}

function renderInstructions() {
    const list = $('#st-serendipity .st-sd__instr-list');
    if (!list.length) return;
    const instrs = instructionList();
    $('#st-serendipity .st-sd__instr-count').text(instrs.length + ' 条 · ' + instrs.filter(x => x.enabled).length + ' 开启');
    if (!instrs.length) {
        list.html('<div class="st-sd__floor-empty">还没有指令。在上面输入一条点「添加」，如「每次回复都用中文」。</div>');
        return;
    }
    const items = instrs.map((it, i) => {
        const checked = it.enabled ? ' checked' : '';
        return `<div class="st-sd__instr${it.enabled ? '' : ' is-off'}" data-id="${it.id}">
            <span class="st-sd__instr-no">${String(i + 1).padStart(2, '0')}</span>
            <span class="st-sd__instr-text">${escapeHtml(it.text)}</span>
            <label class="st-sd__switch st-sd__instr-switch" title="开启/关闭此指令">
                <input type="checkbox" class="st-sd__instr-toggle" data-id="${it.id}"${checked}>
                <span class="st-sd__switch-slider"></span>
            </label>
            <button type="button" class="st-sd__instr-del" data-id="${it.id}" title="删除" aria-label="删除"><svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1 1l8 8M9 1L1 9"/></svg></button>
        </div>`;
    }).join('');
    list.html(items);
}

// ---------------- 一致性检查 UI ----------------
function updateCheckBadge() {
    const tab = $('#st-serendipity .st-sd__tab[data-tab="check"]');
    if (!tab.length) return;
    const n = settings.checks.length;
    tab.html(n ? ('检查<span class="st-sd__tab-badge">' + n + '</span>') : '检查');
    tab.toggleClass('st-sd__tab--warn', n > 0);
}

function renderChecks() {
    const list = $('#st-serendipity .st-sd__check-list');
    if (!list.length) return;
    updateCheckBadge();
    const toggle = $('#st-serendipity .st-sd__check-toggle');
    if (toggle.length) toggle.prop('checked', !!settings.injectChecks);
    $('#st-serendipity .st-sd__fix-toggle').prop('checked', !!settings.autoFixTime);
    $('#st-serendipity .st-sd__check-count').text(settings.checks.length ? settings.checks.length + ' 处冲突' : '无冲突');
    if (!settings.checks.length) {
        list.html('<div class="st-sd__check-clear-state"><svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="21"/><circle class="soft" cx="24" cy="24" r="16"/><path d="M16 24.5l5.5 5.5L33 18.5"/></svg>'
            + '<div><strong>未发现冲突</strong><span>点「立即检查」让模型排查一次（只调用一次模型）。</span></div></div>');
        return;
    }
    const codes = { time: 'TIME', state: 'STATE', other: 'OTHER' };
    list.html(settings.checks.map(c => {
        const label = CHECK_TYPE_LABELS[c.type] || '其他';
        const cls = c.type === 'time' ? 'st-sd__check--time' : (c.type === 'state' ? 'st-sd__check--state' : 'st-sd__check--other');
        return '<div class="st-sd__check ' + cls + '" data-id="' + c.id + '">'
            + '<span class="st-sd__check-badge"><b>' + (codes[c.type] || 'OTHER') + '</b>' + escapeHtml(label) + '</span>'
            + '<span class="st-sd__check-text">' + escapeHtml(c.text) + '</span>'
            + '<button type="button" class="st-sd__check-del" data-id="' + c.id + '" title="忽略此条" aria-label="忽略此条"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M1 1l10 10M11 1L1 11"/></svg></button>'
            + '</div>';
    }).join(''));
}

// ---------------- 伏笔/未完成事项 UI ----------------
let foreshadowEditingId = null; // 当前编辑中的伏笔条目 id
let storylineEditingId = null;   // 当前编辑中的剧情线条目 id

function updateForeshadowBadge() {
    const tab = $('#st-serendipity .st-sd__tab[data-tab="fore"]');
    if (!tab.length) return;
    const n = settings.foreshadows.filter(f => f.status !== '已回收').length;
    tab.html(n ? ('伏笔<span class="st-sd__tab-badge">' + n + '</span>') : '伏笔');
    tab.toggleClass('st-sd__tab--warn', n > 0);
}

function renderForeshadows() {
    const list = $('#st-serendipity .st-sd__fore-list');
    if (!list.length) return;
    const toggle = $('#st-serendipity .st-sd__fore-toggle');
    if (toggle.length) toggle.prop('checked', !!settings.injectForeshadows);
    updateForeshadowBadge();
    const open = settings.foreshadows.filter(f => f.status !== '已回收').length;
    $('#st-serendipity .st-sd__fore-count').text(settings.foreshadows.length ? (open + ' 未回收 / ' + settings.foreshadows.length) : '0 条');
    if (!settings.foreshadows.length) {
        list.html('<div class="st-sd__floor-empty">暂无伏笔。把还没揭晓的悬念、没做完的承诺记下来，之后回来一步步推进到「已回收」。</div>');
        return;
    }
    const order = { '未揭示': 0, '进行中': 1, '未解决': 2, '已回收': 3 };
    const items = settings.foreshadows.slice().sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9));
    list.html(items.map(f => {
        if (f.id === foreshadowEditingId) {
            return '<div class="st-sd__fore st-sd__fore--edit" data-id="' + f.id + '">'
                + '<input type="text" class="st-sd__fore-e-title" value="' + escapeHtml(f.title) + '" placeholder="伏笔/未完成事项">'
                + '<input type="text" class="st-sd__fore-e-note" value="' + escapeHtml(f.note) + '" placeholder="备注（可选）">'
                + '<div class="st-sd__fore-actions"><button type="button" class="st-sd__fore-save" data-id="' + f.id + '">保存</button><button type="button" class="st-sd__fore-cancel">取消</button></div>'
                + '</div>';
        }
        const cls = f.status === '已回收' ? 'st-sd__fore-status--done' : 'st-sd__fore-status--open';
        const step = Math.max(0, FORESHADOW_STATUSES.indexOf(f.status));
        const steps = FORESHADOW_STATUSES.map((_, k) => '<i class="' + (k < step ? 'is-past' : k === step ? 'is-now' : '') + '"></i>').join('<em></em>');
        return '<div class="st-sd__fore' + (f.status === '已回收' ? ' is-done' : '') + '" data-id="' + f.id + '">'
            + '<div class="st-sd__fore-head">'
            + '<span class="st-sd__fore-steps" aria-hidden="true">' + steps + '</span>'
            + '<span class="st-sd__fore-title">' + escapeHtml(f.title) + '</span>'
            + '<button type="button" class="st-sd__fore-status ' + cls + '" data-id="' + f.id + '" title="点击推进一步（' + FORESHADOW_STATUSES.join(' → ') + '）">' + escapeHtml(f.status) + '</button>'
            + '<span class="st-sd__memory-actions"><button type="button" class="st-sd__fore-edit" data-id="' + f.id + '">编辑</button><button type="button" class="st-sd__fore-del" data-id="' + f.id + '">删除</button></span>'
            + '</div>'
            + (f.note ? '<div class="st-sd__fore-note">' + escapeHtml(f.note) + '</div>' : '')
            + '</div>';
    }).join(''));
}

function cycleForeshadowStatus(f) {
    const i = FORESHADOW_STATUSES.indexOf(f.status);
    f.status = FORESHADOW_STATUSES[(i + 1) % FORESHADOW_STATUSES.length];
}

// ---------------- 剧情线 / 多线关联（面板） ----------------
const STORYLINE_CODES = { '主线': 'MAIN', '支线': 'SIDE', '感情线': 'BOND', '伏笔线': 'HINT' };

function renderStorylines() {
    const list = $('#st-serendipity .st-sd__sl-list');
    if (!list.length) return;
    $('#st-serendipity .st-sd__sl-enabled').prop('checked', settings.storylineEnabled !== false);
    if (!settings.storylines.length) {
        list.html(sdSec('01', '剧情线', '0 条') + '<div class="st-sd__floor-empty">暂无剧情线。总结时模型会自动提取（「线名|类型|状态|目标|进展」），也可以在下方手动新建。</div>');
        return;
    }
    const statusOrder = { '进行中': 0, '搁置': 1, '已结束': 2 };
    const items = settings.storylines.slice().sort((a, b) => (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9));
    // 所有线共用一把天数标尺：从最早开始的那天到「今天」
    const days = [];
    for (const sl of items) { if (sl.startDay != null) days.push(sl.startDay); if (sl.lastDay != null) days.push(sl.lastDay); }
    if (settings.storyDay != null) days.push(settings.storyDay);
    const d0 = days.length ? Math.min(...days) : 1;
    const d1 = Math.max(d0 + 1, days.length ? Math.max(...days) : d0 + 1);
    const pct = (d) => ((d - d0) / (d1 - d0)) * 100;
    const narrow = (list[0].clientWidth || 640) < 520;
    const tickStep = Math.max(1, Math.ceil((d1 - d0) / (narrow ? 4 : 6)));
    let ruler = '';
    for (let d = d0; d <= d1; d += tickStep) {
        if (d !== d0 && d1 - d <= tickStep * 0.6) break; // 离终点太近就不标，避免与终点刻度挤在一起
        ruler += '<span style="left:' + pct(d).toFixed(2) + '%">D' + d + '</span>';
    }
    ruler += '<span class="is-end" style="left:100%">D' + d1 + '</span>';
    if (settings.storyDay != null) ruler += '<b class="st-sd__sl-now" style="left:' + pct(settings.storyDay).toFixed(2) + '%"></b>';
    const open = items.filter(x => x.status === '进行中').length;
    const cards = items.map(sl => {
        if (sl.id === storylineEditingId) {
            return '<div class="st-sd__sl st-sd__sl--edit" data-id="' + sl.id + '">'
                + '<div class="st-sd__sl-edit-row">'
                + '<input type="text" class="st-sd__sl-e-title" value="' + escapeHtml(sl.title) + '" placeholder="剧情线名">'
                + '<select class="st-sd__sl-e-kind">' + STORYLINE_KINDS.map(k => '<option value="' + k + '"' + (k === sl.kind ? ' selected' : '') + '>' + k + '</option>').join('') + '</select>'
                + '<select class="st-sd__sl-e-status">' + STORYLINE_STATUS.map(x => '<option value="' + x + '"' + (x === sl.status ? ' selected' : '') + '>' + x + '</option>').join('') + '</select>'
                + '</div>'
                + '<input type="text" class="st-sd__sl-e-goal" value="' + escapeHtml(sl.goal) + '" placeholder="目标（可选）">'
                + '<textarea class="st-sd__sl-e-summary" placeholder="当前进展">' + escapeHtml(sl.summary) + '</textarea>'
                + '<div class="st-sd__sl-actions"><button type="button" class="st-sd__sl-save" data-id="' + sl.id + '">保存</button><button type="button" class="st-sd__sl-cancel">取消</button></div>'
                + '</div>';
        }
        const state = sl.status === '进行中' ? 'open' : (sl.status === '已结束' ? 'done' : 'paused');
        const start = sl.startDay != null ? sl.startDay : (sl.lastDay != null ? sl.lastDay : null);
        const end = state === 'open' && settings.storyDay != null ? Math.max(settings.storyDay, sl.lastDay != null ? sl.lastDay : start) : (sl.lastDay != null ? sl.lastDay : start);
        const track = start != null
            ? '<div class="st-sd__sl-track"><span class="st-sd__sl-bar is-' + state + '" style="left:' + pct(start).toFixed(2) + '%;width:' + Math.max(0, pct(end) - pct(start)).toFixed(2) + '%"></span></div>'
            : '';
        const range = start != null ? ('DAY ' + String(start).padStart(3, '0') + ' → ' + (state === 'open' ? 'NOW' : String(end).padStart(3, '0'))) : '';
        const slHead = '<div class="st-sd__sl-head">'
            + '<div class="st-sd__sl-left"><span class="st-sd__sl-tag">' + (STORYLINE_CODES[sl.kind] || 'LINE') + ' · ' + escapeHtml(sl.kind) + '</span>'
            + '<div class="st-sd__sl-titlerow"><span class="st-sd__sl-name">' + escapeHtml(sl.title) + '</span>' + staleBadge(sl.needsReview) + '</div></div>'
            + '<div class="st-sd__sl-right"><button type="button" class="st-sd__sl-status st-sd__sl-status--' + state + '" data-id="' + sl.id + '" title="点击切换状态（' + STORYLINE_STATUS.join(' / ') + '）">' + escapeHtml(sl.status) + '</button>'
            + '<span class="st-sd__memory-actions"><button type="button" class="st-sd__sl-edit" data-id="' + sl.id + '">编辑</button><button type="button" class="st-sd__sl-del" data-id="' + sl.id + '">删除</button></span></div>'
            + '</div>';
        const slBody = track
            + (range ? '<div class="st-sd__sl-days">' + range + '</div>' : '')
            + (sl.goal ? '<div class="st-sd__sl-aim"><b>目标</b>' + escapeHtml(sl.goal) + '</div>' : '')
            + (sl.summary ? '<div class="st-sd__sl-summary">' + escapeHtml(sl.summary) + '</div>' : '');
        return '<div class="st-sd__sl is-' + state + '" data-id="' + sl.id + '">'
            + sdFold('sl-' + sl.id, slHead, slBody, state === 'open')
            + '</div>';
    }).join('');
    list.html(sdSec('01', '剧情线', items.length + ' 条 · ' + open + ' 进行中')
        + '<div class="st-sd__sl-ruler">' + ruler + '</div>'
        + sdSearchBox('sl', '搜索剧情线（线名 / 目标 / 进展）')
        + '<div class="st-sd__sl-rows" data-scope="sl">' + cards + '</div>');
}

function cycleStorylineStatus(sl) {
    const i = STORYLINE_STATUS.indexOf(sl.status);
    sl.status = STORYLINE_STATUS[(i + 1) % STORYLINE_STATUS.length];
}

// 手绘墨线指示：对齐选中项的文字宽度（扣掉左右内边距）；draw=true 时重画一遍
function placeInk(ink, tab, draw) {
    if (!ink || !tab || !tab.offsetWidth) return;
    const cs = getComputedStyle(tab);
    const pl = parseFloat(cs.paddingLeft) || 0, pr = parseFloat(cs.paddingRight) || 0;
    ink.style.width = Math.max(12, tab.offsetWidth - pl - pr) + 'px';
    ink.style.transform = 'translateX(' + (tab.offsetLeft + pl) + 'px)';
    if (draw) {
        ink.classList.remove('is-draw');
        void ink.getBoundingClientRect();
        ink.classList.add('is-draw');
    }
}
// 主页签
function moveTabInk(draw) {
    placeInk(document.querySelector('#st-serendipity .st-sd__tab-ink'), document.querySelector('#st-serendipity .st-sd__tab.is-active'), draw);
}
// 模型页子页签
function moveSubInk(draw) {
    placeInk(document.querySelector('#st-serendipity .st-sd__subnav-ink'), document.querySelector('#st-serendipity .st-sd__subtab.is-active'), draw);
}

function renderCharBinding() {
    const el = $('#st-serendipity .st-sd__char');
    if (!el.length) return;
    el.text(selected_group ? '群聊 · 多角色' : (activeChar || '未绑定角色'));
    $('#st-serendipity .st-sd__bindrow').toggleClass('is-empty', !activeChar && !selected_group);
}

// ---------------- 图标 ----------------
const ICONS = {
    close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
};

// ---------------- 扩展菜单入口 ----------------
// 把入口挂到酒馆的「扩展」菜单（#extensionsMenu，即 wand 菜单），替代悬浮球，不遮挡聊天区
function buildMenuButton() {
    if ($('#st-serendipity-menu-button').length) return;
    const btn = $(`
        <div id="st-serendipity-menu-button" class="list-group-item flex-container flexGap5 interactable"
             title="Serendipity：剧情记忆 + 屏蔽词 + 指令" tabindex="0" role="listitem">
            <div class="fa-fw fa-solid fa-book-open extensionsMenuExtensionButton"></div>
            <span>Serendipity</span>
        </div>`);
    btn.on('click', () => togglePanel());
    $('#extensionsMenu').append(btn);
}

// ---------------- 面板 ----------------
function buildPanel() {
    if ($('#st-serendipity').length) return;
    const html = `
    <div id="st-serendipity" class="st-sd" style="display:none">
      <div class="st-sd__head">
        <div class="st-sd__head-left">
          <div class="st-sd__eyebrow">
            <span>Serendipity</span><i></i>
            <span class="st-sd__version">N° ${VERSION}</span>
            <button type="button" class="st-sd__chk-update" title="检查插件是否有新版本">检查更新</button>
          </div>
          <div class="st-sd__brand">
            <span class="st-sd__title">Serendipity</span>
            <span class="st-sd__subtitle">剧情连续性 · 长期记忆</span>
          </div>
          <div class="st-sd__rule" aria-hidden="true"><span></span><svg viewBox="0 0 34 10"><path d="M2 5h8M24 5h8"/><path d="M17 1l4 4-4 4-4-4z"/><circle cx="17" cy="5" r=".8"/></svg><span></span></div>
          <div class="st-sd__bindrow">
            <svg class="st-sd__avatar" viewBox="0 0 26 26" aria-hidden="true"><circle cx="13" cy="13" r="12"/><circle cx="13" cy="10.5" r="4"/><path d="M5.5 21c1.8-3.4 4.4-5 7.5-5s5.7 1.6 7.5 5"/></svg>
            <span class="st-sd__char"></span>
            <span class="st-sd__bind-tag">BOUND · 绑定角色</span>
          </div>
        </div>
        <button type="button" class="st-sd__close" title="关闭">${ICONS.close}</button>
      </div>
      <div class="st-sd__update" style="display:none">
        <span class="st-sd__update-text"></span>
        <button type="button" class="st-sd__update-go">立即更新</button>
        <button type="button" class="st-sd__update-reload" style="display:none">立即刷新</button>
        <button type="button" class="st-sd__update-later">稍后</button>
      </div>
      <div class="st-sd__tabs">
        <button type="button" class="st-sd__tab is-active" data-tab="model">模型</button>
        <button type="button" class="st-sd__tab" data-tab="memory">记忆</button>
        <button type="button" class="st-sd__tab" data-tab="summary">摘要</button>
        <button type="button" class="st-sd__tab" data-tab="diary">日记</button>
        <button type="button" class="st-sd__tab" data-tab="recall">向量召回</button>
        <button type="button" class="st-sd__tab" data-tab="censor">屏蔽词</button>
        <button type="button" class="st-sd__tab" data-tab="instruct">指令</button>
        <button type="button" class="st-sd__tab" data-tab="time">时间轴</button>
        <button type="button" class="st-sd__tab" data-tab="map">地图</button>
        <button type="button" class="st-sd__tab" data-tab="storyline">剧情线</button>
        <button type="button" class="st-sd__tab" data-tab="people">人物</button>
        <button type="button" class="st-sd__tab" data-tab="fore">伏笔</button>
        <button type="button" class="st-sd__tab" data-tab="check">检查</button>
        <svg class="st-sd__tab-ink" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><path pathLength="100" d="M0 6.5 Q 25 4.6 50 6.5 T 100 6.5"/></svg>
      </div>

      <div class="st-sd__pane" data-pane="memory" style="display:none">
        <div class="st-sd__story-time"></div>
        <div class="st-sd__sec"><b>01</b><h3>自动记忆</h3><i></i></div>
        <div class="st-sd__toolbar">
          <label class="st-sd__switch"><input type="checkbox" class="st-sd__mem-toggle"><span class="st-sd__switch-slider"></span></label>
          <span class="st-sd__label">每轮结束后自动做结构化总结</span>
          <button type="button" class="st-sd__export">导出</button>
        </div>
        <div class="st-sd__sec"><b>02</b><h3>手动补记</h3><i></i></div>
        <div class="st-sd__add-row">
          <input type="text" class="st-sd__note-input" placeholder="手动补记一条剧情历史（立刻记下某个设定/事件，写进 char history）">
          <button type="button" class="st-sd__add-note">补记</button>
        </div>
        <div class="st-sd__sec"><b>03</b><h3>世界书归档</h3><i></i></div>
        <div class="st-sd__world-row">
          <input type="text" class="st-sd__world-search" placeholder="搜索世界书（空格分隔多个关键词，回车选中第一个）" autocomplete="off">
          <select class="st-sd__world-select" title="选择要注入记忆的世界书"></select>
        </div>
        <div class="st-sd__world-row">
          <button type="button" class="st-sd__inject-world">注入世界书</button>
          <label class="st-sd__switch st-sd__vec-switch" title="开启后，归档条目会标记 vectorized，交给酒馆内置「向量存储」按语义召回原文（需在酒馆扩展里启用向量存储的「世界书向量化」并配好 embedding 源，否则这些条目召回不到）">
            <input type="checkbox" class="st-sd__vec-toggle"><span class="st-sd__switch-slider"></span>
          </label>
          <span class="st-sd__vec-label">归档用向量召回</span>
        </div>
        <div class="st-sd__world-alert" style="display:none"></div>
        <div class="st-sd__sec"><b>04</b><h3>备份</h3><i></i></div>
        <div class="st-sd__reset-row">
          <button type="button" class="st-sd__backup-export">导出备份</button>
          <button type="button" class="st-sd__backup-import">导入备份</button>
          <input type="file" class="st-sd__backup-file" accept=".json,application/json" style="display:none">
          <button type="button" class="st-sd__reset">清空本聊天数据</button>
        </div>
        <div class="st-sd__hint">备份是一个 JSON 文件，包含全部聊天的记忆、时间轴、人物等数据以及屏蔽词、指令，不含 API Key；换设备或重装前可先导出。</div>
        <div class="st-sd__sec"><b>05</b><h3>界面</h3><i></i></div>
        <div class="st-sd__toolbar">
          <label class="st-sd__switch"><input type="checkbox" class="st-sd__intro-toggle"><span class="st-sd__switch-slider"></span></label>
          <span class="st-sd__label">打开面板时播放开屏动画（每次刷新页面后播一次）</span>
          <button type="button" class="st-sd__intro-preview">预览</button>
        </div>
      </div>

      <div class="st-sd__pane" data-pane="summary" style="display:none">
        <div class="st-sd__summary-status"></div>
        <div class="st-sd__toolbar st-sd__trim-row">
          <label class="st-sd__switch"><input type="checkbox" class="st-sd__clean-toggle"><span class="st-sd__switch-slider"></span></label>
          <span class="st-sd__label">摘要前剔除状态栏 / HTML / 思维链</span>
        </div>
        <div class="st-sd__toolbar st-sd__trim-row">
          <span class="st-sd__label">要剔除的标签</span>
          <input type="text" class="st-sd__clean-tags" spellcheck="false" placeholder="如 status,details,StatusBlock（逗号分隔）">
        </div>
        <div class="st-sd__toolbar st-sd__trim-row">
          <label class="st-sd__switch"><input type="checkbox" class="st-sd__floorauto-toggle"><span class="st-sd__switch-slider"></span></label>
          <span class="st-sd__label">每轮结束后自动给这一层写摘要（每轮多调用一次摘要模型）</span>
        </div>
        <div class="st-sd__toolbar st-sd__trim-row">
          <label class="st-sd__switch"><input type="checkbox" class="st-sd__trim-toggle"><span class="st-sd__switch-slider"></span></label>
          <span class="st-sd__label">摘要后隐藏旧楼层，只发最近</span>
          <input type="number" class="st-sd__trim-keep" min="5" max="500" step="1">
          <span class="st-sd__label">层原文</span>
          <button type="button" class="st-sd__unhide-all" title="把插件隐藏的旧楼层全部恢复显示，并关闭自动隐藏">取消隐藏</button>
          <span class="st-sd__trim-state"></span>
        </div>
        <div class="st-sd__toolbar st-sd__trim-row">
          <span class="st-sd__label">剧情历史每轮最多注入</span>
          <input type="number" class="st-sd__hist-budget" min="1500" max="60000" step="500">
          <span class="st-sd__label">字</span>
          <span class="st-sd__hist-state"></span>
        </div>
        <div class="st-sd__toolbar st-sd__trim-row">
          <label class="st-sd__label"><input type="checkbox" class="st-sd__compress-on"> 每</label>
          <input type="number" class="st-sd__compress-every" min="10" max="10000" step="10">
          <span class="st-sd__label">层自动做一次区间摘要（关闭则不再做）</span>
        </div>
        <div class="st-sd__toolbar st-sd__trim-row">
          <label class="st-sd__label"><input type="checkbox" class="st-sd__rollup-on"> 剧情历史超预算时，自动把旧段合并成章/卷（每次调用一次摘要模型，关闭则只按预算截断）</label>
        </div>
        <div class="st-sd__toolbar st-sd__summary-bar">
          <button type="button" class="st-sd__read-chat" title="读取当前页面的聊天记录，重新分好楼层">读取</button>
          <button type="button" class="st-sd__calibrate" title="合并重复的剧情线、同名人物、完全相同的伏笔（不可撤销）">一键校准</button>
          <button type="button" class="st-sd__single-summary" title="调用摘要 API，逐层把还没摘要的楼层批量补成详细摘要（一层一条）">批量补记<svg viewBox="0 0 18 8" aria-hidden="true"><path d="M0 4h16M13 1l3 3-3 3"/></svg></button>
        </div>
        <div class="st-sd__summary-history"></div>
        <div class="st-sd__sec"><b>∑</b><h3>每轮注入</h3><i></i><span class="st-sd__ledger-total"></span></div>
        <div class="st-sd__ledger"></div>
        <details class="st-sd__fold2" data-fold="pin">
          <summary><div class="st-sd__sec"><b>∞</b><h3>永不遗忘</h3><i></i><span class="st-sd__pin-count"></span></div></summary>
          <div class="st-sd__fold2-body">
            <div class="st-sd__add-row">
              <input type="text" class="st-sd__pin-input" placeholder="手动记下一条永远不能忘的事，如「沈昭不能吃杏仁」">
              <button type="button" class="st-sd__pin-add">记下</button>
            </div>
            <input type="search" class="st-sd__search" data-search="pin" placeholder="搜索永不遗忘（关键词 / 天数）" autocomplete="off" spellcheck="false">
            <div class="st-sd__pin-list" data-scope="pin"></div>
            <div class="st-sd__hint">每轮总结时模型会自动挑出关键事实（转折、关系、生死、承诺、纪念日、秘密、规则）写进这里；它们每轮都会发给模型（约 900 字以内），不参与压缩。消息被重新生成或删除时，对应条目会自动撤销。</div>
          </div>
        </details>
      </div>

      <div class="st-sd__pane" data-pane="diary" style="display:none">
        <div class="st-sd__diary"></div>
        <div class="st-sd__hint">日记跟随剧情时间：每过一天（第 X 天 → 第 X+1 天）自动为刚结束的那天写一篇叙事日记。书脊上的数字是第几天，点书翻阅。</div>
      </div>

      <div class="st-sd__pane" data-pane="recall" style="display:none">
        <div class="st-sd__recall-status"></div>

        <div class="st-sd__sec"><b>01</b><h3>自动召回注入</h3><i></i></div>
        <div class="st-sd__recall-inject">
          <label class="st-sd__switch"><input type="checkbox" class="st-sd__recall-inject-toggle"><span class="st-sd__switch-slider"></span></label>
          <span class="st-sd__label">生成前自动召回相关资料，注入正文</span>
        </div>
        <div class="st-sd__tune">
          <label class="st-sd__tune-cell"><span class="st-sd__tune-name">召回条数</span><input type="number" class="st-sd__recall-inject-topk" min="1" max="20" step="1"><span class="st-sd__tune-sub">最多注入几条</span></label>
          <label class="st-sd__tune-cell"><span class="st-sd__tune-name">字数预算</span><input type="number" class="st-sd__recall-inject-budget" min="0" max="20000" step="100"><span class="st-sd__tune-sub">总字数上限，0 不限</span></label>
          <label class="st-sd__tune-cell"><span class="st-sd__tune-name">候选阈值</span><input type="number" class="st-sd__recall-inject-threshold" min="0" max="1" step="0.05"><span class="st-sd__tune-sub">越低候选越多</span></label>
          <label class="st-sd__tune-cell"><span class="st-sd__tune-name">候选条数</span><input type="number" class="st-sd__recall-inject-querytopk" min="1" max="100" step="1"><span class="st-sd__tune-sub">先取多少再加权挑选</span></label>
        </div>
        <div class="st-sd__recall-rebuild-row">
          <button type="button" class="st-sd__recall-rebuild">清空并重建</button>
          <span class="st-sd__recall-index-state"></span>
        </div>
        <details class="st-sd__note"><summary>说明</summary>
          <p>把本角色当前的数据（记忆/长期记忆/时间线/人物/关系/未回收伏笔/世界状态）用插件 API 的 embeddings 生成向量、存进浏览器本地（localStorage，按聊天分空间），数据变化后自动增量同步（只处理新增/改动的条目），每次生成前按最新消息语义召回。</p>
          <p>需要已配置插件 API，并在上面单独填 embedding 模型（走它的 /embeddings 端点，不依赖酒馆向量存储、不回退聊天 API）。每条首次建索引会调一次 embedding，会产生用量；换模型会自动全量重建。</p>
        </details>

        <div class="st-sd__sec"><b>02</b><h3>手动预览</h3><i></i></div>
        <div class="st-sd__recall-world-row">
          <span class="st-sd__label">范围</span>
          <select class="st-sd__recall-world" title="默认查 Serendipity 自己的索引（和实际召回用的是同一份）；也可选一本世界书，查酒馆向量存储里归档的向量"></select>
        </div>
        <input type="text" class="st-sd__recall-world-search" placeholder="搜索世界书（空格分隔多个关键词，回车选中第一个）" autocomplete="off">
        <div class="st-sd__recall-search">
          <input type="text" class="st-sd__recall-input" placeholder="输入一句话，看语义召回会带回哪几条，如「上次约定的地点」" autocomplete="off">
          <button type="button" class="st-sd__recall-run">语义搜索</button>
        </div>
        <div class="st-sd__tune st-sd__tune--2">
          <label class="st-sd__tune-cell"><span class="st-sd__tune-name">阈值</span><input type="number" class="st-sd__recall-threshold" min="0" max="1" step="0.05"><span class="st-sd__tune-sub">没结果就调到 0</span></label>
          <label class="st-sd__tune-cell"><span class="st-sd__tune-name">条数</span><input type="number" class="st-sd__recall-topk" min="1" max="20" step="1"><span class="st-sd__tune-sub">最多显示几条</span></label>
        </div>
        <details class="st-sd__note"><summary>说明</summary>
          <p>预览的调参只影响这里，不改实际召回。默认查 Serendipity 自己的索引（和实际召回是同一个集合），按语义相似度从高到低列出；只看向量相似度，不含实际注入时的重要性/时间/人物加权、关键词补充和去重。已被删改但索引还没同步的条目会标灰。</p>
          <p>选一本世界书则改查酒馆向量存储里归档的向量，需要酒馆「世界书向量化」已启用且开过至少一轮生成。没结果时把「阈值」调低到 0 试试。</p>
        </details>
        <div class="st-sd__recall-list"></div>
      </div>

      <div class="st-sd__pane" data-pane="censor" style="display:none">
        <div class="st-sd__sec"><b>01</b><h3>屏蔽词</h3><i></i><span class="st-sd__word-count"></span></div>
        <div class="st-sd__toolbar">
          <label class="st-sd__switch"><input type="checkbox" class="st-sd__censor-toggle"><span class="st-sd__switch-slider"></span></label>
          <span class="st-sd__label">启用屏蔽（全局，所有角色和聊天共用）</span>
        </div>
        <div class="st-sd__add-row">
          <input type="text" class="st-sd__word-input" placeholder="输入要屏蔽的词，如「极其」">
          <button type="button" class="st-sd__add-word">添加</button>
        </div>
        <div class="st-sd__word-list"></div>
        <div class="st-sd__hint">添加后，剧情和状态栏里已出现的这个词会立刻被删掉，同时提醒模型以后别再写。</div>
      </div>

      <div class="st-sd__pane" data-pane="instruct" style="display:none">
        <div class="st-sd__sec"><b>01</b><h3>指令</h3><i></i><span class="st-sd__instr-count"></span></div>
        <div class="st-sd__add-row">
          <input type="text" class="st-sd__instr-input" placeholder="输入一条指令，如「每次回复都用中文」">
          <button type="button" class="st-sd__add-instr">添加</button>
        </div>
        <div class="st-sd__instr-list"></div>
        <div class="st-sd__hint">每轮生成都会读取开启的指令，优先级高于剧情和角色设定。指令跟着角色卡走：同一张角色卡的所有聊天共用。</div>
      </div>

      <div class="st-sd__pane" data-pane="time" style="display:none">
        <div class="st-sd__sec"><b>01</b><h3>时间锚点</h3><i></i></div>
        <div class="st-sd__axis-current"></div>
        <div class="st-sd__add-row">
          <input type="number" class="st-sd__axis-day" placeholder="第几天" min="0">
          <input type="text" class="st-sd__axis-time" placeholder="年月日几时几分">
          <input type="text" class="st-sd__axis-loc" placeholder="地点">
          <button type="button" class="st-sd__axis-save">设定</button>
        </div>
        <div class="st-sd__hint">手动改锚点后，下一次总结从这里接力推进。时间线按天分组、只叠加不覆盖，每一幕都可编辑或删除。</div>
        <div class="st-sd__axis-hints"></div>
        <div class="st-sd__axis-list"></div>
      </div>

      <div class="st-sd__pane" data-pane="map" style="display:none">
        <div class="st-sd__map"></div>
      </div>

      <div class="st-sd__pane" data-pane="storyline" style="display:none">
        <div class="st-sd__toolbar"><label class="st-sd__label"><input type="checkbox" class="st-sd__sl-enabled"> 启用剧情线（关闭后总结不再提取剧情线、不注入正文；已有的线保留）</label></div>
        <div class="st-sd__sl-list"></div>
        <div class="st-sd__sec"><b>02</b><h3>新建剧情线</h3><i></i></div>
        <div class="st-sd__add-row">
          <input type="text" class="st-sd__sl-title" placeholder="剧情线名，如「调查身世」">
          <select class="st-sd__sl-kind" title="类型">
            ${STORYLINE_KINDS.map(k => `<option value="${k}">${k}</option>`).join('')}
          </select>
          <select class="st-sd__sl-status" title="状态">
            ${STORYLINE_STATUS.map(s => `<option value="${s}">${s}</option>`).join('')}
          </select>
          <input type="text" class="st-sd__sl-goal" placeholder="目标（可空，如「查明父母下落」）">
          <button type="button" class="st-sd__sl-add">添加</button>
        </div>
        <div class="st-sd__hint">总结时模型会自动提取剧情线并按线名合并（历史不删不改），这里也可以手动加。「进行中」的线会注入正文，让模型持续推进目标；「已结束 / 搁置」不注入。点状态签可切换。</div>
      </div>

      <div class="st-sd__pane" data-pane="people" style="display:none">
        <div class="st-sd__sec"><b>01</b><h3>人物档案</h3><i></i><span class="st-sd__npc-count"></span></div>
        <div class="st-sd__toolbar">
          <label class="st-sd__switch" title="开启后，每次总结会自动把在场人物登记进人物档案，并带出模型给出的年龄/简介/身份域与身体/心理/目标/秘密/承诺（身份域只补空字段、状态快照更新；同名多个按身份域自动归属，拿不准的会弹在下方待你确认）">
            <input type="checkbox" class="st-sd__npc-auto"><span class="st-sd__switch-slider"></span>
          </label>
          <span class="st-sd__label">总结时自动登记在场人物</span>
        </div>
        <div class="st-sd__pending"></div>
        <div class="st-sd__npc-list"></div>
        <div class="st-sd__alias-box"></div>
        <details class="st-sd__fold">
          <summary>登记新人物</summary>
          <div class="st-sd__add-row">
            <input type="text" class="st-sd__npc-world" placeholder="世界/平行世界（可空）">
            <input type="text" class="st-sd__npc-timeline" placeholder="时间线/前世今生（可空）">
            <input type="text" class="st-sd__npc-identity" placeholder="身份/职业（可空）">
          </div>
          <div class="st-sd__add-row">
            <input type="text" class="st-sd__npc-name" placeholder="姓名">
            <input type="text" class="st-sd__npc-age" placeholder="年龄（可空，如「24」）">
            <input type="text" class="st-sd__npc-note" placeholder="简介（可空，如「北境斥候队长」）">
            <button type="button" class="st-sd__npc-add">添加</button>
          </div>
          <div class="st-sd__hint">身份域（世界 · 时间线 · 身份）用来区分同名角色：前世「沈昭 · 将军」与今生「沈昭 · 医生」是两个独立的人。身体 / 心理 / 目标 / 秘密 / 承诺是当前状态，总结时自动更新；其中目标、秘密、承诺会注入正文让 AI 牢记。</div>
        </details>

        <div class="st-sd__sec"><b>02</b><h3>关系 · 好感</h3><i></i><span class="st-sd__rel-count"></span></div>
        <div class="st-sd__rel-list"></div>
        <details class="st-sd__fold">
          <summary>建立关系线</summary>
          <div class="st-sd__add-row">
            <select class="st-sd__rel-a" title="人物A（谁对谁）"></select>
            <select class="st-sd__rel-b" title="人物B"></select>
            <input type="text" class="st-sd__rel-relation" placeholder="当前关系（如「暧昧」，可空）">
            <button type="button" class="st-sd__rel-add">建立</button>
          </div>
          <div class="st-sd__hint">关系回答「现在是什么」，下面的轨迹回答「怎么变成现在这样」。总结发现关系变化时自动追加到轨迹（只追加、不覆盖），也可以手动补记。</div>
        </details>

        <div class="st-sd__sec"><b>03</b><h3>物品 · 日程</h3><i></i><span class="st-sd__world-count"></span></div>
        <div class="st-sd__add-row">
          <select class="st-sd__world-cat">
            ${WORLD_CATS.map(c => `<option value="${c}">${c}</option>`).join('')}
          </select>
          <input type="text" class="st-sd__world-input" placeholder="如：一把生锈的匕首 / 三天后在城门口见面">
          <button type="button" class="st-sd__world-add">添加</button>
        </div>
        <div class="st-sd__world-list"></div>
      </div>

      <div class="st-sd__pane" data-pane="fore" style="display:none">
        <div class="st-sd__sec"><b>01</b><h3>伏笔</h3><i></i><span class="st-sd__fore-count"></span></div>
        <div class="st-sd__add-row">
          <input type="text" class="st-sd__fore-input" placeholder="记下一条伏笔或没做完的事，如「那封没拆的信」">
          <button type="button" class="st-sd__fore-add">添加</button>
        </div>
        <div class="st-sd__toolbar">
          <label class="st-sd__switch st-sd__fore-switch" title="开启后把未完成的伏笔注入正文提醒模型">
            <input type="checkbox" class="st-sd__fore-toggle"><span class="st-sd__switch-slider"></span>
          </label>
          <span class="st-sd__label">把未完成伏笔注入正文提醒模型</span>
        </div>
        <div class="st-sd__fore-list"></div>
        <div class="st-sd__hint">每条伏笔走四步：未揭示 → 未解决 → 进行中 → 已回收，点状态签往下走一步。默认不注入正文；打开上面的开关后，会提醒模型别忘了、也别提前说破。</div>
      </div>

      <div class="st-sd__pane" data-pane="check" style="display:none">
        <div class="st-sd__sec"><b>01</b><h3>一致性检查</h3><i></i><span class="st-sd__check-count"></span></div>
        <div class="st-sd__toolbar">
          <button type="button" class="st-sd__check-run">立即检查</button>
          <button type="button" class="st-sd__check-fix" title="删除重复时间线、压回超出当前天数的数据、补全记忆缺失的天数；不改模型生成的文本">修复时间数据</button>
          <button type="button" class="st-sd__check-clear">清空</button>
        </div>
        <div class="st-sd__toolbar">
          <label class="st-sd__switch st-sd__check-switch" title="开启后把已发现的冲突注入正文提醒模型避免重犯">
            <input type="checkbox" class="st-sd__check-toggle"><span class="st-sd__switch-slider"></span>
          </label>
          <span class="st-sd__label">把冲突注入正文提醒模型</span>
        </div>
        <div class="st-sd__toolbar">
          <label class="st-sd__switch st-sd__fix-switch" title="开启后每轮总结完自动修复时间数据（默认关，只检测提醒）">
            <input type="checkbox" class="st-sd__fix-toggle"><span class="st-sd__switch-slider"></span>
          </label>
          <span class="st-sd__label">每轮总结后自动修复时间数据</span>
        </div>
        <div class="st-sd__check-list"></div>
        <div class="st-sd__hint">让模型对照时间轴、时间线、物品日程排查矛盾（比如当前才第 10 天，却出现了第 12 天的事；某人已经离开却又出场）。只在点「立即检查」时调用一次模型。</div>
      </div>

      <div class="st-sd__pane" data-pane="model">
        <div class="st-sd__subnav">
          <button type="button" class="st-sd__subtab is-active" data-mview="overview">总览</button>
          <button type="button" class="st-sd__subtab" data-mview="memory_summary">记忆总结</button>
          <button type="button" class="st-sd__subtab" data-mview="embedding">向量</button>
          <button type="button" class="st-sd__subtab" data-mview="incremental_digest">摘要</button>
          <button type="button" class="st-sd__subtab" data-mview="providers">API 提供方</button>
          <button type="button" class="st-sd__subtab" data-mview="budget">Token 预算</button>
          <button type="button" class="st-sd__subtab" data-mview="logs">测试与日志</button>
          <svg class="st-sd__tab-ink st-sd__subnav-ink" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><path pathLength="100" d="M0 6.5 Q 25 4.6 50 6.5 T 100 6.5"/></svg>
        </div>
        <div class="st-sd__mview" data-mview-pane="overview"></div>
        <div class="st-sd__mview" data-mview-pane="memory_summary" style="display:none"></div>
        <div class="st-sd__mview" data-mview-pane="embedding" style="display:none"></div>
        <div class="st-sd__mview" data-mview-pane="incremental_digest" style="display:none"></div>
        <div class="st-sd__mview" data-mview-pane="providers" style="display:none"></div>
        <div class="st-sd__mview" data-mview-pane="budget" style="display:none"></div>
        <div class="st-sd__mview" data-mview-pane="logs" style="display:none"></div>
      </div>
      <div class="st-sd__modal-overlay st-sd__model-overlay" style="display:none">
        <div class="st-sd__modal st-sd__model-modal">
          <div class="st-sd__modal-title">选择模型<span class="st-sd__model-modal-sub"></span></div>
          <input type="text" class="st-sd__model-search" placeholder="输入关键词过滤模型（可留空看全部）" autocomplete="off">
          <div class="st-sd__model-list"></div>
          <div class="st-sd__modal-actions">
            <button type="button" class="st-sd__modal-cancel st-sd__model-cancel">取消</button>
          </div>
        </div>
      </div>
      <div class="st-sd__modal-overlay st-sd__floor-overlay" style="display:none">
        <div class="st-sd__modal st-sd__floor-modal">
          <div class="st-sd__modal-title">楼层摘要<span class="st-sd__floor-modal-tag"></span><span class="st-sd__floor-modal-status"></span></div>
          <div class="st-sd__floor-modal-body"></div>
          <div class="st-sd__modal-actions">
            <button type="button" class="st-sd__modal-cancel">关闭</button>
          </div>
        </div>
      </div>
      <div class="st-sd__modal-overlay st-sd__place-overlay" style="display:none">
        <div class="st-sd__modal st-sd__place-modal">
          <div class="st-sd__modal-k"><span class="st-sd__place-modal-k"></span></div>
          <div class="st-sd__modal-title"><span class="st-sd__place-modal-name"></span><span class="st-sd__place-modal-sub"></span></div>
          <div class="st-sd__place-modal-body"></div>
          <div class="st-sd__modal-actions">
            <button type="button" class="st-sd__modal-cancel">关闭</button>
          </div>
        </div>
      </div>
      <div class="st-sd__modal-overlay st-sd__diary-overlay" style="display:none">
        <div class="st-sd__modal st-sd__diary-modal">
          <div class="st-sd__modal-k"><span class="st-sd__diary-modal-day"></span></div>
          <div class="st-sd__modal-title st-sd__diary-modal-title"></div>
          <div class="st-sd__diary-modal-body"></div>
          <div class="st-sd__modal-actions">
            <button type="button" class="st-sd__modal-cancel">关闭</button>
          </div>
        </div>
      </div>
    </div>`;
    $('body').append(html);
    bindPanelEvents();
    mountInkFx(document.getElementById('st-serendipity'), { version: VERSION }); // 墨线外壳：粒子场 + 线框角标（唯一主题）
    if (window.ResizeObserver) {
        const ro = new ResizeObserver(() => { moveTabInk(false); moveSubInk(false); });
        document.querySelectorAll('#st-serendipity .st-sd__tab, #st-serendipity .st-sd__subtab').forEach(t => ro.observe(t));
        let lastW = { diary: 0, map: 0 };
        const art = new ResizeObserver((ents) => {
            for (const en of ents) {
                const key = en.target.classList.contains('st-sd__diary') ? 'diary' : 'map';
                const w = Math.round(en.contentRect.width);
                if (!w || Math.abs(w - lastW[key]) < 8) continue;
                lastW[key] = w;
                requestAnimationFrame(() => { if (key === 'diary') renderDiary(); else renderMap(); });
            }
        });
        document.querySelectorAll('#st-serendipity .st-sd__diary, #st-serendipity .st-sd__map').forEach(n => art.observe(n));
    }
    renderModelOverview(); // 模型页现在是默认首页：进来先看到三个任务各自用哪个模型，未配置就引导去接 API
}

function bindPanelEvents() {
    const panel = $('#st-serendipity');

    // 开关
    panel.find('.st-sd__mem-toggle').on('change', function () {
        settings.memoryEnabled = this.checked;
        saveSettings();
        updatePromptInjection();
    });
    panel.find('.st-sd__censor-toggle').prop('checked', censorOn()).on('change', function () {
        sharedPrefs().censorEnabled = this.checked;
        saveSettings();
        updatePromptInjection();
        if (this.checked) applyCensorAll(); else syncCensorObserver();
        renderBlockedWords(); // 计数和「已关闭」淡化样式跟着变
    });

    // 关闭
    panel.find('.st-sd__close').on('click', () => togglePanel(false));
    // 开屏动画：开关 + 预览
    panel.on('change', '.st-sd__intro-toggle', function () {
        sharedPrefs().introOff = !this.checked;
        saveSettings();
    });
    panel.on('click', '.st-sd__intro-preview', () => showIntro(true));

    // 模型管理页：子导航切换（视图重建式渲染，切换时按子视图刷一次）
    const showModelView = (name) => {
        panel.find('.st-sd__subtab').removeClass('is-active');
        panel.find('.st-sd__subtab[data-mview="' + name + '"]').addClass('is-active');
        panel.find('.st-sd__mview').hide();
        panel.find('.st-sd__mview[data-mview-pane="' + name + '"]').show();
        if (name === 'overview') renderModelOverview();
        else if (name === 'providers') renderModelProviders();
        else if (name === 'budget') renderModelBudget();
        else if (name === 'logs') renderModelLogs();
        else renderTaskEditor(name);
        moveSubInk(true);
    };
    panel.find('.st-sd__subtab').on('click', function () { showModelView($(this).data('mview')); });
    panel.on('click', '.st-sd__mgo', function () { showModelView(String($(this).data('mview'))); });

    // tab 切换
    panel.find('.st-sd__tab').on('click', function () {
        const name = $(this).data('tab');
        panel.find('.st-sd__tab').removeClass('is-active');
        $(this).addClass('is-active');
        moveTabInk(true);
        panel.find('.st-sd__pane').hide();
        panel.find(`.st-sd__pane[data-pane="${name}"]`).show();
        if (name === 'recall') renderRecall();
        else if (name === 'model') showModelView('overview');
        else if (name === 'summary') renderSummaryStatus();
        else if (name === 'diary') renderDiary();
        else if (name === 'map') renderMap();
    });

    // 读取：读当前页聊天记录，重新计算摘要状态
    panel.find('.st-sd__read-chat').on('click', () => {
        if (!Array.isArray(chat) || !chat.length) { toastr.info('当前没有聊天记录可读取'); return; }
        renderSummaryStatus();
        toastr.success('已读取当前聊天，共分 ' + summaryFloors().length + ' 层');
    });
    // 永不遗忘：手动记下 / 移除
    const addPin = () => {
        const inp = panel.find('.st-sd__pin-input');
        const text = String(inp.val() || '').trim();
        if (!text) return;
        if (!Array.isArray(settings.pinnedFacts)) settings.pinnedFacts = [];
        settings.pinnedFacts.push({ id: uid(), text: text.slice(0, 120), day: settings.storyDay, time: Date.now(), manual: true });
        inp.val('');
        saveSettings(); updatePromptInjection(); renderPinned();
    };
    panel.on('click', '.st-sd__pin-add', addPin);
    panel.on('keydown', '.st-sd__pin-input', (e) => { if (e.key === 'Enter') addPin(); });
    panel.on('click', '.st-sd__pin-del', function () {
        const id = String($(this).attr('data-id'));
        settings.pinnedFacts = (settings.pinnedFacts || []).filter(p => String(p.id) !== id);
        saveSettings(); updatePromptInjection(); renderPinned();
    });
    // 剧情历史注入预算
    panel.on('change', '.st-sd__sl-enabled', function () {
        settings.storylineEnabled = this.checked;
        saveSettings(); updatePromptInjection(); renderStorylines();
        toastr.info(this.checked ? '剧情线已开启' : '剧情线已关闭：之后总结不再提取，正文不再注入剧情线');
    });
    panel.on('change', '.st-sd__compress-on', function () { settings.autoCompress = this.checked; saveSettings(); renderTrimState(); });
    panel.on('change', '.st-sd__compress-every', function () {
        let v = parseInt(this.value, 10);
        if (isNaN(v)) v = 100;
        settings.autoCompressEvery = Math.max(10, Math.min(10000, v));
        this.value = settings.autoCompressEvery;
        saveSettings(); renderTrimState();
    });
    panel.on('change', '.st-sd__rollup-on', function () { settings.historyRollup = this.checked; saveSettings(); renderTrimState(); });
    panel.on('change', '.st-sd__hist-budget', function () {
        let v = parseInt(this.value, 10);
        if (isNaN(v)) v = 6000;
        settings.historyBudget = Math.max(1500, Math.min(60000, v));
        this.value = settings.historyBudget;
        saveSettings();
        updatePromptInjection();
        renderTrimState();
        maybeRollupHistory();
    });
    // 发送时裁剪旧楼层：开关 + 保留层数
    panel.on('change', '.st-sd__clean-toggle', function () { settings.cleanForSummary = this.checked; saveSettings(); });
    panel.on('change', '.st-sd__clean-tags', function () { settings.cleanTags = String(this.value || '').trim(); saveSettings(); });
    panel.on('change', '.st-sd__floorauto-toggle', function () { settings.autoFloorSummary = this.checked; saveSettings(); });
    panel.on('change', '.st-sd__trim-toggle', function () { settings.trimPrompt = this.checked; saveSettings(); renderTrimState(); syncHiddenFloors(); });
    panel.on('click', '.st-sd__unhide-all', async function () {
        const btn = $(this);
        btn.prop('disabled', true);
        try {
            const n = await unhideAllFloors();
            renderTrimState();
            renderLedger();
            if (n) toastr.success('已恢复显示 ' + n + ' 条被插件隐藏的旧楼层，自动隐藏已关闭');
            else toastr.info('没有需要恢复的旧楼层，自动隐藏已关闭');
        } catch (e) {
            console.error('[Serendipity] 取消隐藏失败：', e);
            toastr.error('取消隐藏失败：' + safeErrorText(e));
        } finally {
            btn.prop('disabled', false);
        }
    });
    panel.on('change', '.st-sd__trim-keep', function () {
        let v = parseInt(this.value, 10);
        if (isNaN(v)) v = 30;
        settings.trimKeepFloors = Math.max(5, Math.min(500, v));
        this.value = settings.trimKeepFloors;
        saveSettings();
        syncHiddenFloors();
    });
    // 批量补记：调 API 逐层把未摘要的楼层补成详细摘要（一层一条）
    panel.find('.st-sd__single-summary').on('click', summarizeAllFloors);
    panel.on('click', '.st-sd__alias-del', function () {
        const a = String($(this).attr('data-alias'));
        if (settings.aliases) delete settings.aliases[a];
        saveSettings(); renderAliases();
    });
    panel.on('click', '.st-sd__alias-add', function () {
        const a = String(panel.find('.st-sd__alias-a').val() || '').trim();
        const b = String(panel.find('.st-sd__alias-b').val() || '').trim();
        if (!a || !b || a === b) { toastr.warning('请填写别名和正式名（两者不能相同）'); return; }
        applyAliases([{ a, b }]);
        saveSettings(); renderAliases();
    });
    panel.find('.st-sd__calibrate').on('click', function () {
        if (!confirm('一键校准会合并重复的剧情线、同名人物和完全相同的伏笔，合并后无法撤销。继续吗？')) return;
        const n = calibrateData();
        const total = n.storylines + n.entities + n.relations + n.foreshadows;
        saveSettings();
        updatePromptInjection();
        renderStorylines();
        renderPeople();
        renderForeshadows();
        toastr[total ? 'success' : 'info']('校准完成：剧情线合并 ' + n.storylines + '，人物合并 ' + n.entities + '，关系线合并 ' + n.relations + '，伏笔合并 ' + n.foreshadows);
    });
    // 点击楼层/区间/补记胶囊查看；弹窗关闭
    panel.on('click', '.st-sd__floor-pill', function () {
        const $t = $(this);
        if ($t.data('block')) openBlockModal(String($t.data('block')));
        else openFloorModal(parseInt($t.data('floor'), 10));
    });
    // 剧情历史卡片：点开看全文；展开/收起全部
    panel.on('click', '.st-sd__hist-card', function () { openBlockModal(String($(this).data('block'))); });
    panel.on('click', '.st-sd__hist-more', () => { summaryHistoryExpanded = !summaryHistoryExpanded; renderSummaryStatus(); });
    panel.on('click', '.st-sd__floor-overlay .st-sd__modal-cancel', closeFloorModal);
    panel.on('click', '.st-sd__floor-redo', function () { summarizeOneFloor(parseInt($(this).attr('data-floor'), 10)); });
    // 手动编辑摘要：直接改这一层所在的剧情历史条目文本（会进入模型每轮读取的历史）
    panel.on('click', '.st-sd__floor-edit', function () {
        const floor = parseInt($(this).attr('data-floor'), 10);
        const f = summaryFloors().find(x => x.index === floor);
        const b = f && f.blockId ? (settings.charHistory || []).find(x => x.id === f.blockId) : null;
        if (!b) return;
        $('#st-serendipity .st-sd__floor-modal-body').html('<textarea class="st-sd__floor-edit-text" rows="12" spellcheck="false">' + escapeHtml(b.text || '') + '</textarea>'
            + '<div class="st-sd__floor-redo-row"><button type="button" class="st-sd__floor-save" data-block="' + escapeHtml(b.id) + '" data-floor="' + floor + '">保存修改</button> '
            + '<button type="button" class="st-sd__floor-cancel" data-floor="' + floor + '">取消</button></div>');
    });
    panel.on('click', '.st-sd__floor-cancel', function () { openFloorModal(parseInt($(this).attr('data-floor'), 10)); });
    panel.on('click', '.st-sd__floor-save', async function () {
        const id = String($(this).attr('data-block'));
        const floor = parseInt($(this).attr('data-floor'), 10);
        const text = String($('#st-serendipity .st-sd__floor-edit-text').val() || '').trim();
        const b = (settings.charHistory || []).find(x => x.id === id);
        if (!b) { toastr.warning('找不到这条摘要，可能已被重新生成'); return; }
        if (!text) { toastr.warning('摘要不能为空'); return; }
        b.text = text;
        b.edited = true;
        await saveSettingsImmediate();
        updatePromptInjection();
        renderSummaryStatus();
        openFloorModal(floor);
        toastr.success('摘要已保存');
    });
    panel.on('click', '.st-sd__diary-redo', async function () {
        const btn = $(this).prop('disabled', true).text('生成中…');
        try { await regenerateDiaryEntry(String($(this).data('id'))); }
        finally { btn.prop('disabled', false).text('重新生成这一天'); }
    });
    panel.on('click', '.st-sd__floor-overlay', function (e) { if (e.target === this) closeFloorModal(); });
    // 日记：点书架上的书打开弹窗；弹窗关闭
    panel.on('click', '.st-sd__diary-del', function () {
        const id = String($(this).attr('data-id'));
        const d = (settings.diary || []).find(x => x.id === id);
        if (!d) return;
        if (!confirm('确定删除第 ' + (d.day != null ? d.day : '?') + ' 天的这篇日记吗？（不可撤销）')) return;
        settings.diary = settings.diary.filter(x => x.id !== id);
        saveSettings();
        renderDiary();
        closeDiaryModal();
        toastr.success('已删除这篇日记');
    });
    panel.on('click', '.st-sd__diary-book', function () {
        openDiaryModal(String($(this).data('diary')));
    });
    panel.on('click', '.st-sd__diary-overlay .st-sd__modal-cancel', closeDiaryModal);
    // 地图：点地点看到访记录（用 attr 取名字，避免 jQuery 把纯数字地名转成数字）
    panel.on('click', '.st-sd__map-loc', function () {
        openPlaceModal(String($(this).attr('data-place') || ''));
    });
    panel.on('click', '.st-sd__map-view', function () {
        const v = String($(this).attr('data-view'));
        if (v === mapView) return;
        mapView = v === 'globe' ? 'globe' : 'map';
        renderMap();
    });
    panel.on('click', '.st-sd__place-overlay .st-sd__modal-cancel', closePlaceModal);
    panel.on('click', '.st-sd__place-overlay', function (e) { if (e.target === this) closePlaceModal(); });
    panel.on('click', '.st-sd__diary-overlay', function (e) { if (e.target === this) closeDiaryModal(); });
    // 模型选择弹窗：点模型即绑定到当前任务
    panel.on('click', '.st-sd__model-item', function () {
        const overlay = $('#st-serendipity .st-sd__model-overlay');
        const data = overlay.data('picker');
        const modelId = String($(this).data('model') || '');
        if (!data || !modelId) return;
        closeModelPicker();
        bindModelToTask(data.taskId, data.providerId, modelId, '弹窗选择');
        toastr.success('已绑定：' + modelId);
    });
    panel.on('input', '.st-sd__model-search', renderModelPickerList);
    panel.on('click', '.st-sd__model-overlay .st-sd__model-cancel', closeModelPicker);
    panel.on('click', '.st-sd__model-overlay', function (e) { if (e.target === this) closeModelPicker(); });
    // 导出记忆
    panel.find('.st-sd__export').on('click', exportMemories);
    // 注入世界书（事件委托，按钮即使被重建也始终能触发）
    panel.on('click', '.st-sd__inject-world', injectToWorldBook);
    // 搜索世界书：边输入边过滤下拉；回车选中第一个匹配项
    panel.on('input', '.st-sd__world-search', () => renderWorldSelect());
    panel.on('input', '.st-sd__recall-world-search', () => renderRecallScope());
    panel.on('keydown', '.st-sd__recall-world-search', function (e) {
        if (e.key !== 'Enter') return;
        const hit = filterWorldNames(recallScopeNames(), this.value)[0];
        if (!hit) return;
        this.value = '';
        renderRecallScope();
        panel.find('.st-sd__recall-world').val('world:' + hit);
        toastr.success('预览范围已选「' + hit + '」');
    });
    panel.on('keydown', '.st-sd__world-search', function (e) {
        if (e.key !== 'Enter') return;
        const hit = filterWorldNames(Array.isArray(world_names) ? world_names : [], this.value)[0];
        if (!hit) return;
        settings.worldBook = hit;
        saveSettings();
        this.value = '';
        renderWorldSelect();
        toastr.success('已选择世界书「' + hit + '」');
    });
    // 选择要注入的世界书（事件委托）
    panel.on('change', '.st-sd__world-select', function () {
        settings.worldBook = this.value || '';
        saveSettings();
    });
    // 归档条目是否标记 vectorized（语义召回）
    panel.find('.st-sd__vec-toggle').on('change', function () {
        settings.archiveVectorized = this.checked;
        saveSettings();
    });
    // 手动补记一条记忆
    panel.find('.st-sd__add-note').on('click', addManualNote);
    panel.find('.st-sd__note-input').on('keydown', (e) => { if (e.key === 'Enter') addManualNote(); });
    // 向量召回（语义搜索）：独立类目，输入一句话调酒馆向量存储查一次
    panel.find('.st-sd__recall-run').on('click', runSemanticSearch);
    panel.find('.st-sd__recall-input').on('keydown', (e) => { if (e.key === 'Enter') runSemanticSearch(); });
    // 复制召回结果原文
    panel.on('click', '.st-sd__recall-copy', function () {
        const item = $(this).closest('.st-sd__recall-item');
        const text = (item.find('.st-sd__recall-text').text() || item.find('.st-sd__recall-body').text()); // 只复制正文，不带元信息和相似度
        if (!text) return;
        copyText(text).then(() => toastr.success('已复制')).catch(() => toastr.error('复制失败'));
    });
    // 注入正文开关
    panel.find('.st-sd__recall-inject-toggle').on('change', function () {
        settings.semanticRecall.enabled = this.checked;
        saveSettings();
        updatePromptInjection();
        if (this.checked) scheduleSemanticSync(); // 开启就立即（防抖）建索引，别等下一轮总结才建
        renderRecallIndexState();
    });
    // 注入调参（召回条数 / 候选阈值 / 候选条数）
    panel.on('change', '.st-sd__recall-inject-topk, .st-sd__recall-inject-threshold, .st-sd__recall-inject-querytopk, .st-sd__recall-inject-budget', function () {
        const sr = settings.semanticRecall;
        const t = parseInt(panel.find('.st-sd__recall-inject-topk').val(), 10);
        const th = parseFloat(panel.find('.st-sd__recall-inject-threshold').val());
        const qk = parseInt(panel.find('.st-sd__recall-inject-querytopk').val(), 10);
        if (!isNaN(t) && t >= 1) sr.topK = t;
        if (!isNaN(th) && th >= 0) sr.threshold = th;
        if (!isNaN(qk) && qk >= 1) sr.queryTopK = qk;
        const bd = parseInt(panel.find('.st-sd__recall-inject-budget').val(), 10);
        if (!isNaN(bd) && bd >= 0) sr.charBudget = bd;
        saveSettings();
    });
    // 清空并重建索引：先清掉本聊天的本地向量缓存再全量重新嵌入
    panel.find('.st-sd__recall-rebuild').on('click', async function () {
        const issue = embedIssue();
        if (issue) { toastr.warning(issue); return; }
        if (!confirm('清空并重建会把本聊天的全部条目重新做一遍 embedding（走插件 API 的 embeddings 端点，会产生用量）。确定吗？')) return;
        const btn = $(this);
        btn.prop('disabled', true);
        try {
            const ok = await requestSemanticSync({ rebuild: true });
            if (ok) toastr.success('语义索引已重建');
        } finally {
            btn.prop('disabled', false);
        }
    });
    // 一键清空当前角色数据
    panel.find('.st-sd__reset').on('click', resetCurrentChar);
    // 备份 / 恢复
    panel.find('.st-sd__backup-export').on('click', exportBackup);
    panel.find('.st-sd__backup-import').on('click', () => panel.find('.st-sd__backup-file').trigger('click'));
    panel.find('.st-sd__backup-file').on('change', async function () {
        const f = this.files && this.files[0];
        this.value = '';
        await importBackupFile(f);
    });
    // 插件更新
    panel.find('.st-sd__chk-update').on('click', () => checkPluginUpdate({ manual: true }));
    panel.find('.st-sd__update-go').on('click', performPluginUpdate);
    panel.find('.st-sd__update-reload').on('click', () => location.reload());
    panel.find('.st-sd__update-later').on('click', () => { updateCache().notifiedAt = Date.now(); saveSettings(); panel.find('.st-sd__update').hide(); });
    renderUpdateState();

    // ---------------- 模型管理页操作（事件委托：视图重建后仍生效） ----------------
    panel.on('click', '.st-sd__mauto', async function () {
        const taskId = String($(this).data('task'));
        const btn = $(this).prop('disabled', true);
        try {
            const r = modelRoot();
            const hasCache = (Array.isArray(r.providers) ? r.providers : []).some(p => r.modelCache && r.modelCache[p.id] && Array.isArray(r.modelCache[p.id].list) && r.modelCache[p.id].list.length);
            if (!hasCache) { toastr.warning('还没有任何提供方的模型列表缓存，请先到「API 提供方」拉取模型'); return; }
            const picked = autoSelectModel(taskId);
            if (picked) { toastr.success('已为「' + TASK_LABELS[taskId] + '」自动选择：' + picked.modelId); renderTaskEditor(taskId); renderModelOverview(); }
            else toastr.warning('没有合适候选（' + (taskId === 'embedding' ? '需要 embedding 模型' : '对话任务没有非 embedding 模型') + '），请手动绑定');
        } finally { btn.prop('disabled', false); }
    });
    panel.on('click', '.st-sd__mfetch', async function () {
        const taskId = String($(this).data('task'));
        const providerId = String(panel.find('.st-sd__mprov[data-task="' + taskId + '"]').val() || '');
        if (!providerId) { toastr.warning('请先选择提供方'); return; }
        const btn = $(this).prop('disabled', true);
        try {
            const list = await fetchModelList(providerId);
            toastr.success('已拉取 ' + list.length + ' 个模型，请在弹窗里点选');
            renderTaskEditor(taskId);
            openModelPicker(taskId, providerId);
        } catch (e) { toastr.error('拉取失败：' + safeErrorText(e, (findProvider(providerId) || {}).key)); }
        finally { btn.prop('disabled', false); }
    });
    panel.on('change', '.st-sd__mprov', function () {
        const taskId = String($(this).data('task'));
        const providerId = String(this.value);
        const r = modelRoot();
        const cached = (providerId && r.modelCache && r.modelCache[providerId] && Array.isArray(r.modelCache[providerId].list)) ? r.modelCache[providerId].list : [];
        panel.find('#st-sd__mmodel-dl-' + taskId).html(cached.map(m => '<option value="' + escapeHtml(m.id) + '"></option>').join(''));
    });
    panel.on('click', '.st-sd__mbind', function () {
        const taskId = String($(this).data('task'));
        const providerId = String(panel.find('.st-sd__mprov[data-task="' + taskId + '"]').val() || '');
        const modelId = String(panel.find('.st-sd__mmodel[data-task="' + taskId + '"]').val() || '').trim();
        if (!providerId) { toastr.warning('请先选择提供方'); return; }
        if (!modelId) { toastr.warning('请填写模型名（或先拉取模型列表）'); return; }
        bindModelToTask(taskId, providerId, modelId, '手动绑定');
        toastr.success('已绑定：' + modelId);
    });
    panel.on('click', '.st-sd__fbind', function () {
        const taskId = String($(this).data('task'));
        const providerId = String(panel.find('.st-sd__fprov[data-task="' + taskId + '"]').val() || '');
        const modelId = String(panel.find('.st-sd__fmodel[data-task="' + taskId + '"]').val() || '').trim();
        const auto = panel.find('.st-sd__fauto[data-task="' + taskId + '"]').is(':checked');
        if (!providerId || !modelId) { toastr.warning('请选择副提供方并填写副模型名'); return; }
        const r = modelRoot();
        r.fallbackBindings = r.fallbackBindings || {};
        r.fallbackBindings[taskId] = { providerId, modelId, auto, updatedAt: Date.now() };
        saveSettings();
        renderTaskEditor(taskId);
        toastr.success('已保存副 API：' + modelId + (auto ? '（主失败时自动启用）' : '（仅手动，不自动切换）'));
    });
    panel.on('change', '.st-sd__fauto', function () {
        const taskId = String($(this).data('task'));
        const r = modelRoot();
        const fb = r.fallbackBindings && r.fallbackBindings[taskId];
        if (!fb) { toastr.warning('请先保存副 API'); this.checked = false; return; }
        fb.auto = this.checked;
        saveSettings();
        renderTaskEditor(taskId);
    });
    panel.on('click', '.st-sd__fclear', function () {
        const taskId = String($(this).data('task'));
        const r = modelRoot();
        if (r.fallbackBindings) delete r.fallbackBindings[taskId];
        saveSettings();
        renderTaskEditor(taskId);
        toastr.info('已清除副 API');
    });
    panel.on('click', '.st-sd__mclear', function () {
        const taskId = String($(this).data('task'));
        const r = modelRoot();
        if (r.taskBindings) delete r.taskBindings[taskId];
        saveSettings();
        renderTaskEditor(taskId);
        renderModelOverview();
        toastr.info('已清除绑定，回退旧配置');
    });
    panel.on('click', '.st-sd__mprov-add', function () {
        const name = String(panel.find('.st-sd__mprov-name').val() || '').trim();
        const baseUrl = String(panel.find('.st-sd__mprov-url').val() || '').trim();
        const key = String(panel.find('.st-sd__mprov-key').val() || '').trim();
        const contextTokens = Math.max(0, Math.floor(Number(panel.find('.st-sd__mprov-ctx').val()) || 0));
        if (!name || !baseUrl) { toastr.warning('请填写名称和 Base URL'); return; }
        const r = modelRoot();
        r.providers = r.providers || [];
        r.providers.push({ id: 'prov_' + uid(), name, baseUrl, key, protocol: 'openai', modelListEndpoint: '', requestEndpoint: '', embeddingEndpoint: '', contextTokens, timeout: 0, retryPolicy: {}, enabled: true });
        saveSettings();
        panel.find('.st-sd__mprov-name, .st-sd__mprov-url, .st-sd__mprov-key, .st-sd__mprov-ctx').val('');
        renderModelProviders();
        renderModelOverview();
        toastr.success('已添加提供方：' + name + '，点它右边的「拉取模型」获取模型列表');
    });
    panel.on('click', '.st-sd__mprov-fetch', async function () {
        const providerId = String($(this).data('provider'));
        const btn = $(this).prop('disabled', true);
        try {
            const list = await fetchModelList(providerId);
            toastr.success('已拉取 ' + list.length + ' 个模型');
            renderModelProviders();
        } catch (e) { toastr.error('拉取失败：' + safeErrorText(e, (findProvider(providerId) || {}).key)); }
        finally { btn.prop('disabled', false); }
    });
    panel.on('click', '.st-sd__mprov-del', function () {
        const providerId = String($(this).data('provider'));
        const r = modelRoot();
        let touched = false;
        for (const taskId of TASK_IDS) {
            const fb = r.fallbackBindings && r.fallbackBindings[taskId];
            if (fb && fb.providerId === providerId) { delete r.fallbackBindings[taskId]; touched = true; }
            const b = r.taskBindings && r.taskBindings[taskId];
            if (b && b.providerId === providerId) { delete r.taskBindings[taskId]; touched = true; }
        }
        r.providers = (r.providers || []).filter(p => p.id !== providerId);
        if (r.modelCache) delete r.modelCache[providerId];
        saveSettings();
        renderModelProviders();
        renderModelOverview();
        toastr.info('已删除提供方' + (touched ? '（相关绑定已解绑）' : ''));
    });
    panel.on('change', '.st-sd__mbudget', function () {
        const k = String($(this).data('k'));
        let v = parseFloat(this.value);
        if (isNaN(v) || v < 0) v = 0;
        if (k === 'summaryTriggerRatio') v = Math.min(1, Math.max(0, v));
        settings.tokenBudget = settings.tokenBudget || {};
        settings.tokenBudget[k] = Math.floor(v);
        this.value = settings.tokenBudget[k];
        saveSettings();
    });
    panel.on('click', '.st-sd__mtest', async function () {
        const taskId = String($(this).data('task'));
        const btn = $(this).prop('disabled', true);
        try {
            if (taskId === 'embedding') {
                const issue = embedIssue();
                if (issue) { toastr.warning(issue); return; }
                const vecs = await embedTexts(['测试向量'], 20000);
                toastr.success('向量连接成功，维度：' + (vecs && vecs[0] ? vecs[0].length : '?'));
            } else {
                const cfg = getTaskCfg(taskId);
                if (!cfg.url || !cfg.model) { toastr.warning('该任务还没配好模型'); return; }
                const out = await callCustomApi({ prompt: '请回复"OK"两个字母。', cfg });
                let fbMsg = '', fbFail = false;
                const fb = getFallbackCfg(taskId, true); // 配了副 API 就一起测，方便判断是哪一家的问题
                if (fb) {
                    try { await callCustomApi({ prompt: '请回复"OK"两个字母。', cfg: fb }); fbMsg = '；副 API「' + fb.model + '」也连通'; }
                    catch (e2) { fbFail = true; fbMsg = '；副 API 失败：' + safeErrorText(e2, fb.key); }
                }
                toastr[fbFail ? 'warning' : 'success']('主 API 连接成功：' + String(out).trim().slice(0, 30) + fbMsg);
            }
        } catch (e) { toastr.error('连接失败：' + safeErrorText(e)); }
        finally { btn.prop('disabled', false); }
    });

    // 添加屏蔽词
    const addWord = () => {
        const input = panel.find('.st-sd__word-input');
        const w = input.val().trim();
        if (!w) return;
        if (!blockedWordList().includes(w)) {
            blockedWordList().push(w);
            saveSettings();
            renderBlockedWords();
            applyCensorAll();
            updatePromptInjection();
        }
        input.val('');
    };
    panel.find('.st-sd__add-word').on('click', addWord);
    panel.find('.st-sd__word-input').on('keydown', (e) => { if (e.key === 'Enter') addWord(); });

    // 进入编辑态
    panel.on('click', '.st-sd__memory-edit', function () {
        editingId = String($(this).data('id'));
        renderMemories();
        const ta = panel.find('.st-sd__memory-edit-text');
        if (ta.length) {
            ta.focus();
            const v = ta.val();
            ta[0].setSelectionRange(v.length, v.length);
        }
    });
    // 取消编辑
    panel.on('click', '.st-sd__memory-cancel', function () {
        editingId = null;
        renderMemories();
    });
    // 保存编辑
    panel.on('click', '.st-sd__memory-save', function () {
        const id = String($(this).data('id'));
        const m = findMemory(id);
        if (!m) { editingId = null; renderMemories(); return; }
        const ta = panel.find('.st-sd__memory-edit-text');
        const v = (ta.val() || '').trim();
        if (!v) { toastr.warning('内容不能为空'); return; }
        m.text = v;
        const impSel = panel.find('.st-sd__memory-imp-select');
        if (impSel.length) m.importance = impSel.val() || 'B';
        const entSel = panel.find('.st-sd__memory-ent-select');
        if (entSel.length) m.entityRef = entSel.val() || '';
        editingId = null;
        saveSettings();
        updatePromptInjection();
        renderMemories();
        toastr.success('已保存修改');
    });

    // 当前剧情时间锚点（标题）：编辑 / 取消 / 保存
    panel.on('click', '.st-sd__story-edit', function () {
        storyEditing = true;
        renderStoryTime();
        const inp = panel.find('.st-sd__story-e-time');
        if (inp.length) inp.focus();
    });
    panel.on('click', '.st-sd__story-cancel', function () {
        storyEditing = false;
        renderStoryTime();
    });
    panel.on('click', '.st-sd__story-save', function () {
        const dayVal = parseInt(panel.find('.st-sd__story-e-day').val(), 10);
        settings.storyDay = isNaN(dayVal) ? null : dayVal;
        settings.storyTime = (panel.find('.st-sd__story-e-time').val() || '').trim();
        settings.storyLocation = (panel.find('.st-sd__story-e-loc').val() || '').trim();
        settings.storyPeriod = (panel.find('.st-sd__story-e-period').val() || '').trim();
        settings.storyWeather = (panel.find('.st-sd__story-e-weather').val() || '').trim();
        if (settings.storyWeather && settings.storyDay != null) { settings.dayWeather = settings.dayWeather || {}; settings.dayWeather[settings.storyDay] = settings.storyWeather; }
        const stg = panel.find('.st-sd__story-e-relstage').val() || '未表白';
        const lab = (panel.find('.st-sd__story-e-rellabel').val() || '').trim();
        const old = settings.userRelation || {};
        // 手动改过关系就锁定，模型不再覆盖；改回「未表白」且称谓为空 = 交还给模型判断
        settings.userRelation = { stage: stg, label: lab, day: (old.stage === stg ? old.day : settings.storyDay), manual: !(stg === '未表白' && !lab) };
        storyEditing = false;
        saveSettings();
        refreshLocalChecks();
        updatePromptInjection();
        renderMemories();
        renderTimeAxis();
        renderRelationship();
        toastr.success('已保存剧情时间');
    });

    // 事件委托：删除记忆 / 删除屏蔽词
    panel.on('click', '.st-sd__memory-del', function () {
        const id = $(this).data('id');
        const tier = $(this).data('tier');
        if (!confirm('确定删除这条记忆吗？删除后无法恢复。')) return;
        settings.permanentMemories = settings.permanentMemories.filter(m => m.id !== id);
        saveSettings();
        updatePromptInjection();
        renderMemories();
    });
    panel.on('click', '.st-sd__word-del', function () {
        const w = String($(this).data('word'));
        sharedPrefs().blockedWords = blockedWordList().filter(x => x !== w);
        syncCensorObserver();
        saveSettings();
        renderBlockedWords();
        updatePromptInjection();
    });

    // 添加指令
    const addInstr = () => {
        const input = panel.find('.st-sd__instr-input');
        const v = input.val().trim();
        if (!v) return;
        if (!instructionList().some(it => it.text === v)) {
            writableInstructions().push({ id: uid(), text: v, enabled: true });
            saveSettings();
            renderInstructions();
            updatePromptInjection();
        }
        input.val('');
    };
    panel.find('.st-sd__add-instr').on('click', addInstr);
    panel.find('.st-sd__instr-input').on('keydown', (e) => { if (e.key === 'Enter') addInstr(); });

    // 单个指令开关
    panel.on('change', '.st-sd__instr-toggle', function () {
        const id = $(this).data('id');
        const it = instructionList().find(x => x.id === id);
        if (it) {
            it.enabled = this.checked;
            saveSettings();
            updatePromptInjection();
            renderInstructions(); // 计数和关掉后的淡化样式跟着变
        }
    });

    // 删除指令
    panel.on('click', '.st-sd__instr-del', function () {
        const id = $(this).data('id');
        if (activeCharKey && globalSettings.charPrefs[activeCharKey]) globalSettings.charPrefs[activeCharKey].instructions = instructionList().filter(x => x.id !== id);
        else noCharPrefs.instructions = noCharPrefs.instructions.filter(x => x.id !== id);
        saveSettings();
        renderInstructions();
        updatePromptInjection();
    });

    // 待确认的大跨度时间跳跃：采用 / 忽略
    panel.on('click', '.st-sd__jump-ok', function () {
        if (!settings.pendingJump) return;
        applyPendingJump();
        saveSettings();
        updatePromptInjection();
        refreshLocalChecks();
        renderMemories();
        renderTimeAxis();
        toastr.success('已采用时间跳跃');
    });
    panel.on('click', '.st-sd__jump-no', function () {
        settings.pendingJump = null;
        saveSettings();
        renderMemories();
        renderTimeAxis();
    });

    // 时间轴：手动设定锚点
    const saveAxis = () => {
        const dayVal = parseInt(panel.find('.st-sd__axis-day').val(), 10);
        const storyTime = panel.find('.st-sd__axis-time').val().trim();
        const location = panel.find('.st-sd__axis-loc').val().trim();
        if (isNaN(dayVal) && !storyTime && !location) { toastr.warning('请至少填一项（天数/年月日几时几分/地点）'); return; }
        if (!isNaN(dayVal) && dayVal >= 0) { settings.storyDay = dayVal; settings.pendingJump = null; }
        if (storyTime) settings.storyTime = storyTime;
        if (location) settings.storyLocation = location;
        saveSettings();
        updatePromptInjection();
        renderTimeAxis();
        panel.find('.st-sd__axis-day').val('');
        panel.find('.st-sd__axis-time').val('');
        panel.find('.st-sd__axis-loc').val('');
        toastr.success('已设定时间轴');
    };
    panel.find('.st-sd__axis-save').on('click', saveAxis);
    panel.find('.st-sd__axis-time').on('keydown', (e) => { if (e.key === 'Enter') saveAxis(); });
    panel.find('.st-sd__axis-loc').on('keydown', (e) => { if (e.key === 'Enter') saveAxis(); });

    // 人物档案（角色实体）：自动登记开关 + 添加/编辑/删除
    panel.find('.st-sd__npc-auto').on('change', function () {
        settings.autoRegisterEntities = this.checked;
        saveSettings();
    });
    const addNpc = () => {
        const name = panel.find('.st-sd__npc-name').val().trim();
        if (!name) { toastr.warning('姓名必填'); return; }
        const world = panel.find('.st-sd__npc-world').val().trim();
        const timeline = panel.find('.st-sd__npc-timeline').val().trim();
        const identity = panel.find('.st-sd__npc-identity').val().trim();
        const age = panel.find('.st-sd__npc-age').val().trim();
        const note = panel.find('.st-sd__npc-note').val().trim();
        settings.entities.push({ id: uid(), name, age, note, world, timeline, identity, body: '', mind: '', goal: '', secret: '', promise: '' });
        saveSettings();
        updatePromptInjection();
        renderNpcs();
        panel.find('.st-sd__npc-name').val('');
        panel.find('.st-sd__npc-world').val('');
        panel.find('.st-sd__npc-timeline').val('');
        panel.find('.st-sd__npc-identity').val('');
        panel.find('.st-sd__npc-age').val('');
        panel.find('.st-sd__npc-note').val('');
        toastr.success('已添加角色实体「' + name + '」');
    };
    panel.find('.st-sd__npc-add').on('click', addNpc);
    panel.find('.st-sd__npc-note').on('keydown', (e) => { if (e.key === 'Enter') addNpc(); });

    panel.on('click', '.st-sd__npc-edit', function () {
        npcEditingId = String($(this).data('id'));
        renderNpcs();
        const inp = panel.find('.st-sd__npc-e-name');
        if (inp.length) inp.focus();
    });
    panel.on('click', '.st-sd__npc-cancel', function () {
        npcEditingId = null;
        renderNpcs();
    });
    panel.on('click', '.st-sd__npc-save', function () {
        const id = String($(this).data('id'));
        const n = settings.entities.find(x => x.id === id);
        if (!n) { npcEditingId = null; renderNpcs(); return; }
        const name = panel.find('.st-sd__npc-e-name').val().trim();
        if (!name) { toastr.warning('姓名不能为空'); return; }
        n.name = name;
        n.world = panel.find('.st-sd__npc-e-world').val().trim();
        n.timeline = panel.find('.st-sd__npc-e-timeline').val().trim();
        n.identity = panel.find('.st-sd__npc-e-identity').val().trim();
        n.age = panel.find('.st-sd__npc-e-age').val().trim();
        n.note = panel.find('.st-sd__npc-e-note').val().trim();
        n.body = panel.find('.st-sd__npc-e-body').val().trim();
        n.mind = panel.find('.st-sd__npc-e-mind').val().trim();
        n.goal = panel.find('.st-sd__npc-e-goal').val().trim();
        n.secret = panel.find('.st-sd__npc-e-secret').val().trim();
        n.promise = panel.find('.st-sd__npc-e-promise').val().trim();
        npcEditingId = null;
        saveSettings();
        updatePromptInjection();
        renderNpcs();
        toastr.success('已保存');
    });
    panel.on('click', '.st-sd__npc-del', function () {
        const id = String($(this).data('id'));
        const ent = settings.entities.find(x => x.id === id);
        if (!ent) return;
        if (!confirm('确定删除人物档案「' + ent.name + '」吗？关联它的记忆会变为「未关联角色」，关系线会保留人物名字。删除后无法恢复。')) return;
        settings.entities = settings.entities.filter(x => x.id !== id);
        for (const m of settings.permanentMemories) if (m.entityRef === id) m.entityRef = '';
        for (const l of settings.relationshipLines) {
            if (l.a === '@' + id) l.a = ent.name;
            if (l.b === '@' + id) l.b = ent.name;
        }
        for (const p of settings.pendingEntityAssignments) p.candidates = p.candidates.filter(c => c !== id);
        settings.pendingEntityAssignments = settings.pendingEntityAssignments.filter(p => p.candidates.length);
        saveSettings();
        updatePromptInjection();
        renderPeople();
        renderMemories();
    });

    // 待确认同名角色归属：归到某候选 / 新建独立 / 忽略
    const resolvePending = (pid, action) => {
        const idx = settings.pendingEntityAssignments.findIndex(p => p.id === pid);
        if (idx < 0) return;
        const p = settings.pendingEntityAssignments[idx];
        if (action === 'skip') {
            settings.pendingEntityAssignments.splice(idx, 1);
        } else if (action === 'new') {
            settings.entities.push(entityFromInfo(p.name, p));
            settings.pendingEntityAssignments.splice(idx, 1);
            toastr.success('已新建独立实体「' + p.name + '」');
        } else if (action.startsWith('@')) {
            const e = settings.entities.find(x => x.id === action.slice(1));
            if (e) {
                applyEntityInfo(e, p);
                settings.pendingEntityAssignments.splice(idx, 1);
                toastr.success('已归到「' + (e.name + (entityDomain(e) ? '（' + entityDomain(e) + '）' : '')) + '」');
            } else {
                settings.pendingEntityAssignments.splice(idx, 1); // 候选已删，直接清掉
            }
        }
        saveSettings();
        updatePromptInjection();
        renderNpcs();
        renderPendingAssignments();
    };
    panel.on('click', '.st-sd__pend-merge', function () {
        resolvePending(String($(this).data('id')), '@' + String($(this).data('cid')));
    });
    panel.on('click', '.st-sd__pend-new', function () {
        resolvePending(String($(this).data('id')), 'new');
    });
    panel.on('click', '.st-sd__pend-skip', function () {
        resolvePending(String($(this).data('id')), 'skip');
    });

    // 世界状态：添加/编辑/删除
    const addWorld = () => {
        const cat = panel.find('.st-sd__world-cat').val() || WORLD_CATS[0];
        const text = panel.find('.st-sd__world-input').val().trim();
        if (!text) return;
        settings.worldState.push({ id: uid(), cat, text });
        saveSettings();
        updatePromptInjection();
        renderWorldState();
        panel.find('.st-sd__world-input').val('');
    };
    panel.find('.st-sd__world-add').on('click', addWorld);
    panel.find('.st-sd__world-input').on('keydown', (e) => { if (e.key === 'Enter') addWorld(); });

    panel.on('click', '.st-sd__world-edit', function () {
        worldEditingId = String($(this).data('id'));
        renderWorldState();
        const inp = panel.find('.st-sd__world-edit-text');
        if (inp.length) { inp.focus(); const v = inp.val(); inp[0].setSelectionRange(v.length, v.length); }
    });
    panel.on('click', '.st-sd__world-cancel', function () {
        worldEditingId = null;
        renderWorldState();
    });
    panel.on('click', '.st-sd__world-save', function () {
        const id = String($(this).data('id'));
        const e = settings.worldState.find(x => x.id === id);
        if (!e) { worldEditingId = null; renderWorldState(); return; }
        const v = panel.find('.st-sd__world-edit-text').val().trim();
        if (!v) { toastr.warning('内容不能为空'); return; }
        e.text = v;
        worldEditingId = null;
        saveSettings();
        updatePromptInjection();
        renderWorldState();
        toastr.success('已保存');
    });
    panel.on('click', '.st-sd__world-del', function () {
        const id = String($(this).data('id'));
        if (!confirm('确定删除这条世界状态吗？')) return;
        settings.worldState = settings.worldState.filter(x => x.id !== id);
        saveSettings();
        updatePromptInjection();
        renderWorldState();
    });

    // 情感线：建立关系线 / 删除线 / 删除单条变化 / 补记变化
    const addRel = () => {
        const a = panel.find('.st-sd__rel-a').val();
        const b = panel.find('.st-sd__rel-b').val();
        if (!a || !b) { toastr.warning('请选择人物A和人物B'); return; }
        const rel = panel.find('.st-sd__rel-relation').val().trim();
        const line = findRelationshipLine(a, b);
        if (rel) line.current.relationship = rel;
        saveSettings();
        updatePromptInjection();
        renderRelationship();
        panel.find('.st-sd__rel-relation').val('');
        toastr.success('已建立/更新关系线「' + resolveEntityRef(a).display + ' → ' + resolveEntityRef(b).display + '」');
    };
    panel.find('.st-sd__rel-add').on('click', addRel);
    panel.find('.st-sd__rel-relation').on('keydown', (e) => { if (e.key === 'Enter') addRel(); });

    panel.on('click', '.st-sd__rel-del', function () {
        const id = String($(this).data('id'));
        if (!confirm('确定删除整条关系线吗？它的全部变化记录都会一起删除，无法恢复。')) return;
        settings.relationshipLines = settings.relationshipLines.filter(l => l.id !== id);
        saveSettings();
        updatePromptInjection();
        renderRelationship();
    });
    panel.on('click', '.st-sd__rel-row-del', function () {
        const id = String($(this).data('id'));
        if (!confirm('确定删除这条关系变化记录吗？')) return;
        for (const l of settings.relationshipLines) {
            l.history = l.history.filter(h => h.id !== id);
        }
        saveSettings();
        updatePromptInjection();
        renderRelationship();
    });
    panel.on('click', '.st-sd__rel-hist-add', function () {
        const id = String($(this).data('id'));
        const line = settings.relationshipLines.find(l => l.id === id);
        if (!line) return;
        const input = $(this).closest('.st-sd__rel-addhist').find('.st-sd__rel-hist-input');
        const text = input.val().trim();
        if (!text) { toastr.warning('先写点内容再补记'); return; }
        line.history.push({
            id: uid(),
            day: settings.storyDay,
            from: line.current.relationship || '',
            to: text,
            change: '',
            reason: '',
            event: '',
        });
        line.current.relationship = text;
        saveSettings();
        updatePromptInjection();
        renderRelationship();
    });

    // 时间线列表：编辑/删除/保存
    panel.on('click', '.st-sd__tl-edit', function () {
        timelineEditingId = String($(this).data('id'));
        renderTimeAxis();
        const inp = panel.find('.st-sd__tl-e-event');
        if (inp.length) inp.focus();
    });
    panel.on('click', '.st-sd__tl-cancel', function () {
        timelineEditingId = null;
        renderTimeAxis();
    });
    panel.on('click', '.st-sd__tl-save', function () {
        const id = String($(this).data('id'));
        const e = settings.timeline.find(x => x.id === id);
        if (!e) { timelineEditingId = null; renderTimeAxis(); return; }
        const dayVal = parseInt(panel.find('.st-sd__tl-e-day').val(), 10);
        e.day = isNaN(dayVal) ? null : dayVal;
        e.time = panel.find('.st-sd__tl-e-time').val().trim();
        e.location = panel.find('.st-sd__tl-e-loc').val().trim();
        e.event = panel.find('.st-sd__tl-e-event').val().trim();
        timelineEditingId = null;
        syncAnchorFromTimeline(e);   // 改的是最新那条时，标题锚点跟着同步
        saveSettings();
        updatePromptInjection();     // 锚点可能变了，注入的正文要刷新
        renderTimeAxis();
        renderStoryTime();           // 标题同步后立即刷新
        toastr.success('已保存');
    });
    panel.on('click', '.st-sd__tl-del', function () {
        const id = String($(this).data('id'));
        if (!confirm('确定删除这条时间轴记录吗？')) return;
        settings.timeline = settings.timeline.filter(x => x.id !== id);
        saveSettings();
        renderTimeAxis();
    });
    // 批量：勾选 / 全选本天 / 删除本天 / 删除所选 / 移到第X天
    const afterTimelineChange = () => { saveSettings(); updatePromptInjection(); renderTimeAxis(); };
    panel.on('change', '.st-sd__tl-check', function () {
        const id = String($(this).data('id'));
        if (this.checked) timelineSelected.add(id); else timelineSelected.delete(id);
        renderTimeAxis();
    });
    panel.on('click', '.st-sd__tl-day-all', function () {
        const dk = String($(this).attr('data-day'));
        const ids = settings.timeline.filter(e => tlDayKey(e) === dk).map(e => e.id);
        const allSel = ids.length > 0 && ids.every(id => timelineSelected.has(id));
        ids.forEach(id => (allSel ? timelineSelected.delete(id) : timelineSelected.add(id)));
        renderTimeAxis();
    });
    panel.on('click', '.st-sd__tl-day-del', function () {
        const dk = String($(this).attr('data-day'));
        const n = settings.timeline.filter(e => tlDayKey(e) === dk).length;
        const label = dk === 'none' ? '未定日' : '第 ' + dk + ' 天';
        if (!confirm('确定删除' + label + '的全部 ' + n + ' 条时间轴记录吗？（不可撤销）')) return;
        settings.timeline = settings.timeline.filter(e => tlDayKey(e) !== dk);
        afterTimelineChange();
        toastr.success('已删除' + label + '的 ' + n + ' 条记录');
    });
    panel.on('click', '.st-sd__tl-sel-del', function () {
        const n = timelineSelected.size;
        if (!n || !confirm('确定删除所选的 ' + n + ' 条时间轴记录吗？（不可撤销）')) return;
        settings.timeline = settings.timeline.filter(e => !timelineSelected.has(e.id));
        timelineSelected.clear();
        afterTimelineChange();
        toastr.success('已删除 ' + n + ' 条记录');
    });
    panel.on('click', '.st-sd__tl-sel-move', function () {
        const v = parseInt(panel.find('.st-sd__tl-move-to').val(), 10);
        if (isNaN(v) || v < 0) { toastr.warning('请填写要移到的天数（0 或正整数）'); return; }
        let n = 0;
        for (const e of settings.timeline) if (timelineSelected.has(e.id)) { e.day = v; n++; }
        timelineSelected.clear();
        afterTimelineChange();
        toastr.success('已把 ' + n + ' 条移到第 ' + v + ' 天');
    });
    panel.on('click', '.st-sd__tl-recalc', function () {
        if (!confirm('按每条记录的日期重新计算天数（1 月 1 日为第一天）。会修改已有时间轴的「第几天」，确定继续吗？')) return;
        const r = recalcTimelineDays();
        if (!r.anchored) { toastr.warning(r.reason); return; }
        if (r.changed) { afterTimelineChange(); }
        toastr.success('已按日期重算：' + r.total + ' 条带日期的记录，校正 ' + r.changed + ' 条');
    });
    panel.on('click', '.st-sd__tl-sel-clear', function () {
        timelineSelected.clear();
        renderTimeAxis();
    });

    // 伏笔/未完成事项：添加
    const addFore = () => {
        const input = panel.find('.st-sd__fore-input');
        const v = input.val().trim();
        if (!v) return;
        if (!settings.foreshadows.some(f => f.title === v)) {
            settings.foreshadows.push({ id: uid(), title: v, status: '未揭示', note: '', day: settings.storyDay });
            saveSettings();
            renderForeshadows();
        }
        input.val('');
    };
    panel.find('.st-sd__fore-add').on('click', addFore);
    panel.find('.st-sd__fore-input').on('keydown', (e) => { if (e.key === 'Enter') addFore(); });

    // 伏笔：注入开关
    panel.find('.st-sd__fore-toggle').prop('checked', !!settings.injectForeshadows).on('change', function () {
        settings.injectForeshadows = this.checked;
        saveSettings();
        updatePromptInjection();
    });

    // 伏笔：切换状态（循环）
    panel.on('click', '.st-sd__fore-status', function () {
        const id = String($(this).data('id'));
        const f = settings.foreshadows.find(x => x.id === id);
        if (!f) return;
        cycleForeshadowStatus(f);
        saveSettings();
        updatePromptInjection();
        renderForeshadows();
    });

    // 伏笔：编辑/保存/取消/删除
    panel.on('click', '.st-sd__fore-edit', function () {
        foreshadowEditingId = String($(this).data('id'));
        renderForeshadows();
        const inp = panel.find('.st-sd__fore-e-title');
        if (inp.length) inp.focus();
    });
    panel.on('click', '.st-sd__fore-cancel', function () {
        foreshadowEditingId = null;
        renderForeshadows();
    });
    panel.on('click', '.st-sd__fore-save', function () {
        const id = String($(this).data('id'));
        const f = settings.foreshadows.find(x => x.id === id);
        if (!f) { foreshadowEditingId = null; renderForeshadows(); return; }
        const title = panel.find('.st-sd__fore-e-title').val().trim();
        if (!title) { toastr.warning('标题不能为空'); return; }
        f.title = title;
        f.note = panel.find('.st-sd__fore-e-note').val().trim();
        foreshadowEditingId = null;
        saveSettings();
        updatePromptInjection();
        renderForeshadows();
        toastr.success('已保存');
    });
    panel.on('click', '.st-sd__fore-del', function () {
        const id = String($(this).data('id'));
        if (!confirm('确定删除这条伏笔/未完成事项吗？')) return;
        settings.foreshadows = settings.foreshadows.filter(x => x.id !== id);
        saveSettings();
        updatePromptInjection();
        renderForeshadows();
    });

    // 剧情线/多线关联：添加
    const addStoryline = () => {
        const title = panel.find('.st-sd__sl-title').val().trim();
        if (!title) return;
        const kind = panel.find('select.st-sd__sl-kind').val() || '支线';
        const status = panel.find('select.st-sd__sl-status').val() || '进行中'; // 只读新建表单的下拉框，别读到列表里同名的状态按钮
        const goal = panel.find('.st-sd__sl-goal').val().trim();
        const key = title.toLowerCase();
        if (!settings.storylines.some(sl => sl.title && sl.title.trim().toLowerCase() === key)) {
            settings.storylines.push({ id: uid(), title, kind, status, summary: '', goal, startDay: settings.storyDay, lastDay: settings.storyDay });
            saveSettings();
            updatePromptInjection();
            renderStorylines();
        }
        panel.find('.st-sd__sl-title').val('');
        panel.find('.st-sd__sl-goal').val('');
    };
    panel.find('.st-sd__sl-add').on('click', addStoryline);
    panel.find('.st-sd__sl-title').on('keydown', (e) => { if (e.key === 'Enter') addStoryline(); });

    // 剧情线：切换状态（循环：进行中 → 已结束 → 搁置）
    panel.on('click', 'button.st-sd__sl-status', function () {
        const id = String($(this).data('id'));
        const sl = settings.storylines.find(x => x.id === id);
        if (!sl) return;
        cycleStorylineStatus(sl);
        saveSettings();
        updatePromptInjection();
        renderStorylines();
    });

    // 剧情线：编辑/保存/取消/删除
    panel.on('click', '.st-sd__sl-edit', function () {
        storylineEditingId = String($(this).data('id'));
        renderStorylines();
        const inp = panel.find('.st-sd__sl-e-title');
        if (inp.length) inp.focus();
    });
    panel.on('click', '.st-sd__sl-cancel', function () {
        storylineEditingId = null;
        renderStorylines();
    });
    panel.on('click', '.st-sd__sl-save', function () {
        const id = String($(this).data('id'));
        const sl = settings.storylines.find(x => x.id === id);
        if (!sl) { storylineEditingId = null; renderStorylines(); return; }
        const title = panel.find('.st-sd__sl-e-title').val().trim();
        if (!title) { toastr.warning('线名不能为空'); return; }
        sl.title = title;
        sl.kind = panel.find('.st-sd__sl-e-kind').val() || '支线';
        sl.status = panel.find('.st-sd__sl-e-status').val() || '进行中';
        sl.goal = panel.find('.st-sd__sl-e-goal').val().trim();
        sl.summary = panel.find('.st-sd__sl-e-summary').val().trim();
        if (settings.storyDay != null) sl.lastDay = settings.storyDay;
        storylineEditingId = null;
        saveSettings();
        updatePromptInjection();
        renderStorylines();
        toastr.success('已保存');
    });
    panel.on('click', '.st-sd__sl-del', function () {
        const id = String($(this).data('id'));
        if (!confirm('确定删除这条剧情线吗？')) return;
        settings.storylines = settings.storylines.filter(x => x.id !== id);
        saveSettings();
        updatePromptInjection();
        renderStorylines();
    });

    // 一致性检查：注入开关 / 立即检查 / 清空 / 忽略单条
    panel.find('.st-sd__check-toggle').prop('checked', !!settings.injectChecks).on('change', function () {
        settings.injectChecks = this.checked;
        saveSettings();
        updatePromptInjection();
    });
    panel.find('.st-sd__check-run').on('click', runConsistencyCheck);
    panel.find('.st-sd__check-fix').on('click', () => runTimeRepair(true));
    panel.find('.st-sd__fix-toggle').prop('checked', !!settings.autoFixTime).on('change', function () {
        settings.autoFixTime = this.checked;
        saveSettings();
    });
    panel.find('.st-sd__check-clear').on('click', function () {
        if (!settings.checks.length) return;
        if (!confirm('确定清空全部一致性检查结果吗？')) return;
        ignoreLocalChecks(settings.checks);
        settings.checks = [];
        saveSettings();
        renderChecks();
        updatePromptInjection();
    });
    panel.on('click', '.st-sd__check-del', function () {
        const id = String($(this).data('id'));
        ignoreLocalChecks(settings.checks.filter(x => x.id === id));
        settings.checks = settings.checks.filter(x => x.id !== id);
        saveSettings();
        renderChecks();
        updatePromptInjection();
    });
}

// 用真实视口尺寸定位面板，保证手机端一定不出屏（酒馆移动端 body 是 fixed+overflow:hidden，vh/bottom 会失真）
function fitPanelToViewport() {
    // 面板现在由 CSS 固定铺满全屏（桌面/移动端一致），这里只清除可能残留的内联定位，
    // 避免旧版「浮窗 + 四周边距」的内联样式覆盖掉全屏布局。
    const panel = $('#st-serendipity');
    if (!panel.length) return;
    panel.css({ top: '', bottom: '', left: '', right: '', width: '', maxWidth: '', maxHeight: '' });
}

// ---------------- 每轮注入账单 ----------------
// 所有注入都经过这里：记下每个注入块的字数，摘要页「∑ 每轮注入」据此显示占比
const sdPromptLedger = {};
function sdSetPrompt(key, value, ...rest) {
    sdPromptLedger[key] = String(value || '').length;
    return setExtensionPrompt(key, value, ...rest);
}
const LEDGER_LABELS = [
    ['serendipity_instructions', '指令'], ['serendipity_censor', '屏蔽词'], ['serendipity_memory_rules', '记忆底层规则'],
    ['serendipity_pinned', '永不遗忘'], ['serendipity_char_history', '剧情历史'], ['serendipity_time', '当前时间'],
    ['serendipity_world', '物品 · 日程'], ['serendipity_npcs', '人物档案'], ['serendipity_relationship', '关系'],
    ['serendipity_storylines', '剧情线'], ['serendipity_foreshadow', '伏笔'], ['serendipity_checks', '一致性提醒'],
    ['serendipity_semantic_recall', '语义召回'],
];
function renderLedger() {
    const el = $('#st-serendipity .st-sd__ledger');
    if (!el.length || !settings) return;
    const rows = LEDGER_LABELS.map(([k, label]) => ({ label, n: sdPromptLedger[k] || 0 })).filter(r => r.n > 0);
    const total = rows.reduce((a, r) => a + r.n, 0);
    const max = Math.max(1, ...rows.map(r => r.n));
    const hid = hiddenCount();
    const trim = hid ? ('正文：已隐藏 ' + hid + ' 条已摘要的旧消息，只发最近 ' + (settings.trimKeepFloors || 30) + ' 层原文')
        : ('正文：保留最近 ' + (settings.trimKeepFloors || 30) + ' 层原文' + (settings.trimPrompt === false ? '（自动隐藏已关闭）' : '（还没有可隐藏的已摘要旧楼层）'));
    $('#st-serendipity .st-sd__ledger-total').text('约 ' + total + ' 字 / 轮');
    el.html((rows.length ? rows.map(r => '<div class="st-sd__ledger-row"><span>' + r.label + '</span><i><b style="width:' + (r.n / max * 100).toFixed(1) + '%"></b></i><em>' + r.n + '</em></div>').join('') : '<div class="st-sd__floor-empty">还没有注入内容。</div>')
        + '<div class="st-sd__ledger-foot">' + escapeHtml(trim) + '。中文约 1 字 ≈ 1 token；聊天正文由酒馆另算。</div>');
}

// ---------------- 摘要后隐藏旧楼层（和 Anima / 柏宝书 / Horae 同一思路） ----------------
// 已经有摘要、又不在最近 N 层里的旧楼层，打上酒馆的「隐藏」标记（is_system=true，等同 /hide）：酒馆组装提示词时直接跳过它们。
// 原文一个字不删，随时可 /unhide 或点「取消隐藏」恢复。我们自己隐藏的消息另记 extra.sd_hidden，
// 这样楼层编号不会因为隐藏而错位，也不会误动用户自己 /hide 过的消息。
function isSysMsg(m) { return !!(m && m.is_system && !(m.extra && m.extra.sd_hidden)); }
function hiddenCount() { return Array.isArray(chat) ? chat.filter(m => m && m.extra && m.extra.sd_hidden).length : 0; }
function setMesDom(i, hidden) { try { $('#chat .mes[mesid="' + i + '"]').attr('is_system', String(!!hidden)); } catch (_) { /* 忽略 */ } }
// 取消隐藏：直接扫整个聊天（不依赖楼层表、不受同步忙碌标记影响），把插件隐藏过的消息全部恢复，
// 关闭自动隐藏，保存后重新加载聊天，让界面与磁盘数据一致。返回恢复的条数。
async function unhideAllFloors() {
    if (!settings || !Array.isArray(chat)) return 0;
    settings.trimPrompt = false;
    saveSettings();
    if (hideSyncTimer) { clearTimeout(hideSyncTimer); hideSyncTimer = 0; }
    let n = 0;
    chat.forEach((m, i) => {
        if (m && m.extra && m.extra.sd_hidden) { m.is_system = false; delete m.extra.sd_hidden; setMesDom(i, false); n++; }
    });
    if (n) {
        await saveChatConditional();
        await reloadCurrentChat();
    }
    return n;
}
let hideSyncBusy = false, hideSyncTimer = 0;
function scheduleHideSync() {
    if (hideSyncTimer) clearTimeout(hideSyncTimer);
    hideSyncTimer = setTimeout(() => { hideSyncTimer = 0; syncHiddenFloors(); }, 400);
}
async function syncHiddenFloors() {
    if (!settings || !Array.isArray(chat) || !chat.length || hideSyncBusy) return;
    hideSyncBusy = true;
    const st = settings;
    try {
        const on = !!settings.memoryEnabled && settings.trimPrompt !== false;
        const keep = Math.max(5, Math.min(500, Math.floor(Number(settings.trimKeepFloors) || 30)));
        const floors = summaryFloors();
        let changed = 0;
        floors.forEach((f, k) => {
            const shouldHide = on && f.status === 'done' && k < floors.length - keep;
            for (let i = f.first; i <= f.last; i++) {
                const m = chat[i];
                if (!m || isSysMsg(m)) continue; // 真正的系统消息 / 用户自己 /hide 的，不动
                if (shouldHide) {
                    if (i === 0 && !m.is_user) continue; // 开场白不隐藏
                    if (!m.is_system) { m.is_system = true; m.extra = m.extra || {}; m.extra.sd_hidden = true; setMesDom(i, true); changed++; }
                } else if (m.extra && m.extra.sd_hidden) {
                    m.is_system = false; delete m.extra.sd_hidden; setMesDom(i, false); changed++;
                }
            }
        });
        if (changed && settings === st) {
            await saveChatConditional();
            renderTrimState();
            renderLedger();
        }
    } catch (e) {
        console.warn('[Serendipity] 同步隐藏旧楼层失败：', e);
    } finally {
        hideSyncBusy = false;
    }
}

// ---------------- 发送时裁剪旧楼层（省 token） ----------------
// 酒馆生成拦截器（manifest.generate_interceptor）：每次组装提示词前调用，coreChat 是这次发给模型的消息副本。
// 已经被剧情历史（区间摘要 / 单层补记）覆盖、且不在最近 N 层里的消息，从副本里去掉；聊天界面的正文一个字不动。
// 剧情历史没在注入（记忆关闭 / 还没有任何区间摘要）时绝不裁，避免把唯一的信息源删掉。
let lastPromptTrim = null;
const msgKey = (m) => (m ? [m.send_date || '', m.is_user ? 1 : 0, m.name || '', m.swipe_id == null ? 0 : m.swipe_id].join('|') : '');
globalThis.serendipityPromptTrim = async function (coreChat) {
    try {
        if (!settings || !settings.memoryEnabled || settings.trimPrompt === false) return;
        if (!Array.isArray(coreChat) || !coreChat.length || !Array.isArray(chat)) return;
        const hist = Array.isArray(settings.charHistory) ? settings.charHistory : [];
        if (!hist.some(h => h && h.from != null && h.text)) return;
        const keep = Math.max(5, Math.min(500, Math.floor(Number(settings.trimKeepFloors) || 30)));
        const floors = summaryFloors();
        if (floors.length <= keep) return;
        const dropKeys = new Set(), keepKeys = new Set();
        floors.forEach((f, k) => {
            const old = k < floors.length - keep && f.status === 'done';
            for (let i = f.first; i <= f.last; i++) if (chat[i]) (old ? dropKeys : keepKeys).add(msgKey(chat[i]));
        });
        for (const k of keepKeys) dropKeys.delete(k); // 身份键撞车时宁可不裁
        if (!dropKeys.size) return;
        let n = 0;
        for (let i = coreChat.length - 1; i >= 0; i--) {
            if (dropKeys.has(msgKey(coreChat[i]))) { coreChat.splice(i, 1); n++; }
        }
        lastPromptTrim = { at: Date.now(), dropped: n, keep };
        if (n) console.log('[Serendipity] 发送时裁掉 ' + n + ' 条已摘要的旧消息（保留最近 ' + keep + ' 层原文）');
        renderTrimState();
    } catch (e) {
        console.warn('[Serendipity] 裁剪旧楼层失败，本次按原样发送：', e);
    }
};
function renderTrimState() {
    const el = $('#st-serendipity .st-sd__trim-state');
    if (!el.length || !settings) return;
    const bi = $('#st-serendipity .st-sd__hist-budget');
    if (bi.length && document.activeElement !== bi[0]) bi.val(histBudget());
    $('#st-serendipity .st-sd__compress-on').prop('checked', settings.autoCompress !== false);
    if (document.activeElement !== $('#st-serendipity .st-sd__compress-every')[0]) $('#st-serendipity .st-sd__compress-every').val(Math.max(10, Math.floor(Number(settings.autoCompressEvery) || 100)));
    $('#st-serendipity .st-sd__rollup-on').prop('checked', settings.historyRollup !== false);
    const block = buildCharHistoryBlock();
    const ch = (Array.isArray(settings.charChapters) ? settings.charChapters : []);
    $('#st-serendipity .st-sd__hist-state').text('当前注入约 ' + block.length + ' 字' + (ch.length ? ' · 已合并 ' + ch.filter(c => c.level === 1).length + ' 章' + (ch.some(c => c.level > 1) ? ' / ' + ch.filter(c => c.level > 1).length + ' 卷' : '') : ''));
    $('#st-serendipity .st-sd__trim-toggle').prop('checked', settings.trimPrompt !== false);
    $('#st-serendipity .st-sd__floorauto-toggle').prop('checked', settings.autoFloorSummary !== false);
    $('#st-serendipity .st-sd__clean-toggle').prop('checked', settings.cleanForSummary !== false);
    const ct = $('#st-serendipity .st-sd__clean-tags');
    if (ct.length && document.activeElement !== ct[0]) ct.val(typeof settings.cleanTags === 'string' ? settings.cleanTags : CLEAN_TAGS_DEFAULT);
    const inp = $('#st-serendipity .st-sd__trim-keep');
    if (inp.length && document.activeElement !== inp[0]) inp.val(settings.trimKeepFloors || 30);
    const hid = hiddenCount();
    el.text(hid ? ('已隐藏 ' + hid + ' 条旧消息') : (lastPromptTrim ? ('上次发送裁掉 ' + lastPromptTrim.dropped + ' 条旧消息') : ''));
}

// ---------------- 开屏动画 ----------------
// 每次刷新页面后第一次打开面板时播放一次；「不再播放」永久关闭（记忆页 05 界面可重新打开 / 预览）；系统「减少动态效果」时不播
let introShownThisSession = false;
function showIntro(force) {
    const root = document.getElementById('st-serendipity');
    if (!root || !globalSettings) return;
    const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!force && (introShownThisSession || sharedPrefs().introOff || reduce)) return;
    introShownThisSession = true;
    const lite = (window.matchMedia && matchMedia('(pointer: coarse)').matches) || window.innerWidth < 700;
    playIntro(root, {
        name: activeChar || '',
        day: settings ? settings.storyDay : null,
        place: settings ? settings.storyLocation : '',
        version: VERSION,
        reduce,
        lite,
        onDisable: () => {
            sharedPrefs().introOff = true;
            saveSettings();
            syncIntroToggle();
            toastr.info('开屏动画已关闭，可在「记忆」页「05 界面」里重新打开');
        },
    });
}
function syncIntroToggle() {
    $('#st-serendipity .st-sd__intro-toggle').prop('checked', !(globalSettings && sharedPrefs().introOff));
}

function togglePanel(force) {
    const panel = $('#st-serendipity');
    if (!panel.length) return;
    const show = force === undefined ? !panel.is(':visible') : force;
    if (show) {
        fitPanelToViewport();
        panel.show();
        renderMemories();
        renderTimeAxis();
        renderPeople();
        renderBlockedWords();
        renderInstructions();
        renderForeshadows();
        renderStorylines();
        renderChecks();
        renderCharBinding();
        renderRecall();
        requestAnimationFrame(() => { moveTabInk(true); moveSubInk(false); }); // 面板刚显示时页签才有宽度，下一帧对齐墨线
        showIntro(false);
    } else {
        panel.hide();
    }
    // 打开面板时给 body 打标记，用于移动端恢复触摸滚动（ST 移动端给 body 设了 touch-action:none）
    document.body.classList.toggle('st-sd-open', show);
}

// ---------------- 对外只读接口（供第三方插件如 Amor 导演台读取剧情上下文） ----------------
// 无参数调用 → 返回一整段纯文本（旧用法，行为不变）。
// 传入 { purpose, tokenBudget, include } → 返回结构化对象：
//   { schema, revision, tokenBudget, estimatedTokens, truncated, sections: { storyTime, ... }, text }
// 各段按优先级依次占预算，预算不够时低优先级的段被截短或丢弃；revision 随事实内容变化，用于判断「有没有更新」。
const DIRECTOR_SECTIONS = ['storyTime', 'recentMemory', 'timeline', 'characters', 'relationships', 'worldState', 'foreshadows', 'consistency'];
const DIRECTOR_SECTION_TITLES = {
    storyTime: '剧情时间',
    recentMemory: '近期记忆',
    timeline: '时间线（最近）',
    characters: '人物档案',
    relationships: '关系',
    worldState: '世界状态',
    foreshadows: '未完成伏笔',
    consistency: '待处理的一致性问题',
};
const DIRECTOR_DEFAULT_BUDGET = 2500;
const estimateTokens = (t) => Math.ceil(String(t || '').length / 1.5); // 中文偏保守的粗估

function buildDirectorSections() {
    const out = {};
    const timeLine = settings.storyDay != null
        ? '第' + settings.storyDay + '天' + (settings.storyTime ? ' · ' + settings.storyTime : '') + (settings.storyLocation ? ' · ' + settings.storyLocation : '')
        : '';
    if (timeLine) out.storyTime = timeLine;
    const mems = (settings.permanentMemories || []).slice(-3).map(m => m.text).filter(Boolean);
    if (mems.length) out.recentMemory = mems.join('\n');
    const tl = (settings.timeline || []).slice(-10).map(t =>
        '第' + (t.day != null ? t.day : '?') + '天' + (t.location ? ' ' + t.location : '') + '：' + (t.event || '')
    ).join('\n');
    if (tl) out.timeline = tl;
    if ((settings.entities || []).length) out.characters = npcText();
    if ((settings.relationshipLines || []).length) out.relationships = relationshipCurrentText();
    const world = (settings.worldState || []).length ? worldStateLines(worldStateByCat()) : '';
    if (world) out.worldState = world;
    const openFores = (settings.foreshadows || []).filter(f => f && f.status !== '已回收' && f.title && f.title.trim()).slice(-5);
    if (openFores.length) out.foreshadows = openFores.map(f => '[' + f.status + '] ' + f.title).join('；');
    const checks = (settings.checks || []).filter(c => c && c.text && c.text.trim());
    if (checks.length) out.consistency = checks.slice(0, 5).map(c => '- ' + (CHECK_TYPE_LABELS[c.type] || '其他') + '：' + c.text).join('\n');
    return out;
}

// 超出预算时按行截断（保留靠前的行）；一行都放不下则整段丢弃
function fitToBudget(text, tokens) {
    if (estimateTokens(text) <= tokens) return text;
    const lines = text.split('\n');
    const kept = [];
    let used = 0;
    for (const ln of lines) {
        const t = estimateTokens(ln + '\n');
        if (used + t > tokens) break;
        kept.push(ln);
        used += t;
    }
    return kept.join('\n');
}

window.Serendipity = window.Serendipity || {};
window.Serendipity.getDirectorContext = function (opts) {
    if (!settings) return (opts && typeof opts === 'object') ? null : '';
    const all = buildDirectorSections();

    // 旧用法：无参数，整段文本，不裁剪（顺序与格式保持不变）
    if (!opts || typeof opts !== 'object') {
        const legacy = [
            ['storyTime', '剧情时间：', ''],
            ['timeline', '时间线（最近）：\n', ''],
            ['characters', '人物档案：\n', ''],
            ['relationships', '关系：\n', ''],
            ['worldState', '世界状态：\n', ''],
            ['foreshadows', '未完成伏笔：', ''],
            ['recentMemory', '近期记忆：\n', ''],
        ];
        return legacy.filter(([k]) => all[k]).map(([k, head]) => head + all[k]).join('\n\n');
    }

    const include = Array.isArray(opts.include) && opts.include.length
        ? DIRECTOR_SECTIONS.filter(k => opts.include.includes(k))
        : DIRECTOR_SECTIONS.filter(k => k !== 'consistency');
    const budget = Math.max(200, parseInt(opts.tokenBudget, 10) || DIRECTOR_DEFAULT_BUDGET);
    let remaining = budget;
    let truncated = false;
    const sections = {};
    const textParts = [];
    for (const k of include) {
        const raw = all[k];
        if (!raw) continue;
        const title = DIRECTOR_SECTION_TITLES[k];
        const head = title + '：\n';
        const room = remaining - estimateTokens(head);
        if (room <= 0) { truncated = true; continue; }
        const fitted = fitToBudget(raw, room);
        if (!fitted) { truncated = true; continue; }
        if (fitted.length < raw.length) truncated = true;
        sections[k] = fitted;
        textParts.push(head + fitted);
        remaining -= estimateTokens(head + fitted + '\n\n');
    }
    const text = textParts.join('\n\n');
    return {
        schema: 1,
        purpose: typeof opts.purpose === 'string' ? opts.purpose : '',
        // 事实内容变化时 revision 随之变化；调用方对比前后两次的值即可知道要不要重新读取
        revision: String(getStringHash(JSON.stringify(all))),
        tokenBudget: budget,
        estimatedTokens: estimateTokens(text),
        truncated,
        sections,
        text,
    };
};

// 只读：完整的伏笔列表（含 id / 状态 / 备注 / 埋下日），供 Amor 等插件按条规划铺垫与回收；不改任何数据
window.Serendipity.getForeshadows = function () {
    if (!settings) return null;
    return {
        storyDay: settings.storyDay != null ? settings.storyDay : null,
        items: (settings.foreshadows || [])
            .filter(f => f && f.id && typeof f.title === 'string' && f.title.trim())
            .map(f => ({ id: f.id, title: f.title.trim(), status: f.status, note: f.note || '', day: f.day == null ? null : f.day })),
    };
};

// 只读：结构化的角色实体列表（唯一 id / 身份域 world·timeline·identity / 人物状态），
// 供 Risveglio 等插件做身份解析（同名 ≠ 同一身份靠 id 区分，name 只是显示属性）；不改任何数据、不触发总结、不改变现有渲染。
window.Serendipity.getEntities = function () {
    if (!settings) return null;
    return {
        schema: 1,
        revision: String(getStringHash(JSON.stringify(settings.entities || []))),
        items: (settings.entities || []).map(e => ({
            id: e.id,
            name: e.name,
            age: e.age || '',
            note: e.note || '',
            world: e.world || '',
            timeline: e.timeline || '',
            identity: e.identity || '',
            body: e.body || '',
            mind: e.mind || '',
            goal: e.goal || '',
            secret: e.secret || '',
            promise: e.promise || '',
        })),
    };
};


// ---------------- 备份 / 恢复（JSON） ----------------
const BACKUP_APP = 'serendipity-backup';
const BACKUP_MAX_BYTES = 50 * 1024 * 1024;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

function downloadText(filename, text, mime) {
    const blob = new Blob([text], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// 备份只含剧情数据 + 屏蔽词/指令；不含 API 地址和 Key；语义索引快照不导出（换环境后需重新同步）
function buildBackup() {
    const chars = JSON.parse(JSON.stringify(globalSettings.chars));
    for (const cs of Object.values(chars)) {
        if (cs && cs.semanticRecall) cs.semanticRecall.index = { model: '', items: {} };
    }
    return {
        app: BACKUP_APP,
        schema: 1,
        version: VERSION,
        exportedAt: Date.now(),
        chars,
        shared: JSON.parse(JSON.stringify(globalSettings.shared)),
        charPrefs: JSON.parse(JSON.stringify(globalSettings.charPrefs)),
    };
}

function exportBackup() {
    if (!globalSettings) return;
    const d = new Date();
    const stamp = d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes());
    downloadText('serendipity-backup-' + stamp + '.json', JSON.stringify(buildBackup()), 'application/json;charset=utf-8');
    toastr.success('备份已导出（共 ' + Object.keys(globalSettings.chars).length + ' 个聊天的数据，不含 API Key）');
}

function applyBackup(data) {
    const g = globalSettings;
    let imported = 0, skipped = 0;
    for (const [key, raw] of Object.entries(data.chars)) {
        if (UNSAFE_KEYS.has(key) || !/^(avatar|name|group)::/.test(key) || !isPlainObject(raw)) { skipped++; continue; }
        const cs = normalizeCharSettings(JSON.parse(JSON.stringify(raw)));
        delete cs.blockedWords; delete cs.instructions; delete cs.censorEnabled; // 老版本备份里的旧字段，不再属于单个聊天
        cs.semanticRecall.index = { model: '', items: {} };
        g.chars[key] = cs;
        imported++;
    }
    if (isPlainObject(data.shared)) {
        for (const w of normalizeWordList(data.shared.blockedWords)) if (!g.shared.blockedWords.includes(w)) g.shared.blockedWords.push(w);
        if (data.shared.censorEnabled === false) g.shared.censorEnabled = false;
    }
    if (isPlainObject(data.charPrefs)) {
        for (const [ck, p] of Object.entries(data.charPrefs)) {
            if (UNSAFE_KEYS.has(ck) || !/^(avatar|name|group)::/.test(ck) || !isPlainObject(p)) continue;
            const mine = normalizeInstructions(p.instructions);
            if (!mine.length) continue;
            let cur = g.charPrefs[ck];
            if (!isPlainObject(cur)) cur = g.charPrefs[ck] = { instructions: [] };
            cur.instructions = normalizeInstructions(cur.instructions);
            for (const it of mine) if (!cur.instructions.some(x => x.text === it.text)) cur.instructions.push(it);
        }
    }
    return { imported, skipped };
}

async function importBackupFile(file) {
    if (!file) return;
    if (file.size > BACKUP_MAX_BYTES) { toastr.error('备份文件过大（超过 50 MB），已取消导入'); return; }
    let data;
    try {
        data = JSON.parse(await file.text());
    } catch {
        toastr.error('这不是有效的备份文件（不是合法 JSON）');
        return;
    }
    if (!isPlainObject(data) || data.app !== BACKUP_APP || !isPlainObject(data.chars)) {
        toastr.error('这不是 Serendipity 的备份文件');
        return;
    }
    const total = Object.keys(data.chars).length;
    const when = data.exportedAt ? fmtTime(data.exportedAt) : '未知时间';
    if (!confirm('备份导出于 ' + when + (data.version ? '（v' + data.version + '）' : '') + '，含 ' + total + ' 个聊天的数据。\n\n导入会覆盖同一聊天的现有数据，其它聊天的数据保留；屏蔽词、指令与现有的合并。确定导入吗？')) return;

    const { imported, skipped } = applyBackup(data);
    saveSettings();
    activateCharacter();
    updatePromptInjection();
    applyCensorAll();
    renderMemories();
    renderTimeAxis();
    renderPeople();
    renderBlockedWords();
    renderInstructions();
    renderForeshadows();
    renderStorylines();
    renderChecks();
    renderCharBinding();
    $('#st-serendipity .st-sd__censor-toggle').prop('checked', censorOn());
    if (settings.semanticRecall && settings.semanticRecall.enabled) scheduleSemanticSync();
    toastr.success('已导入 ' + imported + ' 个聊天的数据' + (skipped ? '（跳过 ' + skipped + ' 项无法识别的条目）' : ''));
}

// ---------------- 插件更新提醒 ----------------
const UPDATE_CHECK_INTERVAL = 6 * 3600 * 1000;   // 自动检查间隔
const UPDATE_NOTIFY_INTERVAL = 24 * 3600 * 1000; // 弹窗提醒间隔（点了「稍后」不会反复弹）
const updateState = { phase: 'idle', available: false, updated: false, commit: '', error: '' }; // phase: idle | checking | updating

function pluginFolderName() {
    try {
        const m = new URL(import.meta.url).pathname.match(/\/extensions\/third-party\/([^/]+)\/[^/]*$/);
        return m ? decodeURIComponent(m[1]) : '';
    } catch { return ''; }
}
function pluginIsGlobal(folder) {
    try { return stExt.extensionTypes?.['third-party/' + folder] === 'global'; } catch { return false; }
}
function updateCache() {
    const root = extension_settings[extensionName];
    if (!isPlainObject(root.update)) root.update = {};
    return root.update;
}

async function extensionApi(path, folder, timeoutMs) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
        const res = await fetch(path, {
            method: 'POST',
            headers: getRequestHeaders(),
            body: JSON.stringify({ extensionName: folder, global: pluginIsGlobal(folder) }),
            signal: ctrl.signal,
        });
        if (!res.ok) {
            if (res.status === 403) throw new Error('没有权限：这个插件装在酒馆的全局目录，需要用管理员账号更新');
            const t = safeErrorText(await res.text().catch(() => ''), '', 80);
            throw new Error('HTTP ' + res.status + (t ? ' ' + t : ''));
        }
        return await res.json();
    } catch (e) {
        if (e && e.name === 'AbortError') throw new Error('请求超时');
        throw e;
    } finally {
        clearTimeout(timer);
    }
}

function renderUpdateState() {
    const banner = $('#st-serendipity .st-sd__update');
    const link = $('#st-serendipity .st-sd__chk-update');
    if (!banner.length) return;
    const busy = updateState.phase !== 'idle';
    link.text(updateState.phase === 'checking' ? '检查中…' : '检查更新').prop('disabled', busy);
    banner.toggle(updateState.available || updateState.updated || updateState.phase === 'updating');
    banner.find('.st-sd__update-go').toggle(updateState.available && !updateState.updated).prop('disabled', busy)
        .text(updateState.phase === 'updating' ? '更新中…' : '立即更新');
    banner.find('.st-sd__update-reload').toggle(updateState.updated);
    banner.find('.st-sd__update-later').toggle(updateState.available && !updateState.updated && !busy);
    banner.find('.st-sd__update-text').text(
        updateState.updated ? 'Serendipity 已更新' + (updateState.commit ? '（' + updateState.commit + '）' : '') + '，刷新页面后生效。'
            : updateState.phase === 'updating' ? '正在更新，请稍候（需要服务器能访问 GitHub）…'
                : '发现新版本，当前 v' + VERSION + '。'
    );
}

function showUpdateToast() {
    const html = '<div>Serendipity 有新版本可用（当前 v' + VERSION + '）</div>'
        + '<div class="st-sd-toast-actions">'
        + '<button type="button" class="st-sd-toast-btn st-sd-toast-update">立即更新</button>'
        + '<button type="button" class="st-sd-toast-btn st-sd-toast-open">打开面板</button>'
        + '</div>';
    const t = toastr.info(html, 'Serendipity 插件更新', { timeOut: 0, extendedTimeOut: 0, closeButton: true, tapToDismiss: false, escapeHtml: false });
    if (!t) return;
    t.find('.st-sd-toast-update').on('click', () => { toastr.clear(t); performPluginUpdate(); });
    t.find('.st-sd-toast-open').on('click', () => { toastr.clear(t); togglePanel(true); });
}

function maybeNotifyUpdate() {
    if (!updateState.available || updateState.updated) return;
    const c = updateCache();
    if (Date.now() - (c.notifiedAt || 0) < UPDATE_NOTIFY_INTERVAL) return;
    c.notifiedAt = Date.now();
    saveSettings();
    showUpdateToast();
}

async function checkPluginUpdate({ manual = false } = {}) {
    if (updateState.phase !== 'idle') return;
    const folder = pluginFolderName();
    if (!folder) {
        if (manual) toastr.warning('无法确定插件的安装目录，请到「扩展 → 管理扩展」里更新');
        return;
    }
    updateState.phase = 'checking';
    updateState.error = '';
    renderUpdateState();
    try {
        const data = await extensionApi('/api/extensions/version', folder, 30000);
        updateState.available = !!data && data.isUpToDate === false;
        Object.assign(updateCache(), { at: Date.now(), available: updateState.available, ver: VERSION });
        saveSettings();
    } catch (e) {
        updateState.error = safeErrorText(e);
        console.warn('[Serendipity] 检查更新失败：', updateState.error);
        if (manual) toastr.warning('检查更新失败：' + updateState.error);
    } finally {
        updateState.phase = 'idle';
        renderUpdateState();
    }
    if (updateState.error) return;
    if (updateState.available) {
        if (manual) { updateCache().notifiedAt = Date.now(); showUpdateToast(); } else maybeNotifyUpdate();
    } else if (manual) {
        toastr.success('Serendipity 已是最新版本（v' + VERSION + '）');
    }
}

async function performPluginUpdate() {
    if (updateState.phase !== 'idle') return;
    const folder = pluginFolderName();
    if (!folder) { toastr.warning('无法确定插件的安装目录，请到「扩展 → 管理扩展」里更新'); return; }
    updateState.phase = 'updating';
    updateState.error = '';
    renderUpdateState();
    try {
        const data = await extensionApi('/api/extensions/update', folder, 120000);
        updateState.available = false;
        updateState.updated = true;
        updateState.commit = (data && data.shortCommitHash) || '';
        Object.assign(updateCache(), { at: Date.now(), available: false, ver: VERSION });
        saveSettings();
        const t = toastr.success('<div>Serendipity 已更新' + (updateState.commit ? '（' + escapeHtml(updateState.commit) + '）' : '') + '，刷新页面后生效。</div>'
            + '<div class="st-sd-toast-actions"><button type="button" class="st-sd-toast-btn st-sd-toast-reload">立即刷新</button></div>',
            'Serendipity 插件更新', { timeOut: 0, extendedTimeOut: 0, closeButton: true, tapToDismiss: false, escapeHtml: false });
        if (t) t.find('.st-sd-toast-reload').on('click', () => location.reload());
    } catch (e) {
        updateState.error = safeErrorText(e);
        toastr.error('更新失败：' + updateState.error + '。可以到「扩展 → 管理扩展」里手动更新。');
    } finally {
        updateState.phase = 'idle';
        renderUpdateState();
    }
}

// 启动时：先用上次的检查结果（只在版本没变时有效），再按间隔联网检查
function initUpdateReminder() {
    const c = updateCache();
    if (c.ver === VERSION && c.available) updateState.available = true;
    renderUpdateState();
    maybeNotifyUpdate();
    const stale = !c.at || c.ver !== VERSION || Date.now() - c.at > UPDATE_CHECK_INTERVAL;
    if (stale) setTimeout(() => checkPluginUpdate(), 10000);
}

// ---------------- 初始化 ----------------
jQuery(async () => {
    globalSettings = loadSettings();
    activateCharacter();
    buildMenuButton();
    buildPanel();

    // 世界书列表可能尚未加载完成，异步刷新一次下拉
    updateWorldInfoList().then(() => renderWorldSelect()).catch(() => {});

    // 初始屏蔽 + 注入正文提示
    applyCensorAll();
    syncCensorObserver();
    updatePromptInjection();

    // 生成结束后按设定频率自动总结（每 N 轮一次）
    eventSource.on(event_types.GENERATION_ENDED, () => {
        setTimeout(() => {
            if (!settings) return;
            activateCharacter();
            reconcileWithChat(); // 重新生成/滑动后先回滚旧记忆，再按新内容总结
            if (!settings.memoryEnabled) return;
            if (!hasUnsummarizedChat()) return; // 没有新对话（重新进入聊天等触发的生成结束事件）不计轮、不总结
            settings.roundsSinceSummary = (settings.roundsSinceSummary || 0) + 1;
            const every = settings.summarizeEvery || 1;
            const roundReady = settings.roundsSinceSummary >= every;
            // 并列触发：每 N 轮 或 未处理历史 token 达到（输入预算 × 触发比例）都总结。未知上下文时 token 触发自动失效，退回纯轮数。
            const tokenReady = shouldTriggerSummary(pendingSummaryTokens(), resolveTokenBudget(settings.tokenBudget, getTaskModelContext('memory_summary')));
            if (roundReady || tokenReady) {
                if (taskConfigured('memory_summary')) {
                    settings.roundsSinceSummary = 0;
                    summarizeLastRound();
                } else {
                    toastr.info('已达到自动记忆总结触发条件，请在 Serendipity 模型页为「记忆总结」任务绑定提供方与模型', undefined, { timeOut: 8000 });
                }
            }
            maybeAutoFloorSummary(); // 每层自动摘要：给刚完成的这一层写摘要
            maybeRollupHistory(); // 剧情历史超预算时把旧段合并成章/卷（没东西可合并时立即返回）
            maybeAutoCompress(); // 每100楼自动区间总结：总结若已同步置 isSummarizing 会自动跳过，总结没跑或已跑完才触发
        }, 200);
    });
    // 语义召回：在每次生成组装提示词之前执行（酒馆会等这个事件的处理函数跑完），用的是这一轮刚发出的消息
    eventSource.on(event_types.GENERATION_AFTER_COMMANDS, async (type, params, dryRun) => {
        if (dryRun || type === 'quiet') return;
        if (!settings || !settings.semanticRecall || !settings.semanticRecall.enabled) return;
        activateCharacter();
        await runSemanticRecallInjection(type);
    });
    // 消息被删除 / 滑动换版本：对应的记忆立刻回滚（重新生成时酒馆也会先发删除事件）
    const onMessageChanged = () => setTimeout(() => { if (settings) { activateCharacter(); reconcileWithChat(); } }, 100);
    eventSource.on(event_types.MESSAGE_DELETED, onMessageChanged);
    eventSource.on(event_types.MESSAGE_SWIPED, onMessageChanged);
    if (event_types.MESSAGE_EDITED) eventSource.on(event_types.MESSAGE_EDITED, onMessageChanged);
    // 切换聊天/角色后：切换到「该角色 + 该聊天」对应的数据（不同聊天界面各自独立）
    eventSource.on(event_types.CHAT_CHANGED, () => {
        // 语义召回块是上个聊天的资料，立刻清掉，免得新聊天第一次生成带着旧剧情
        sdSetPrompt('serendipity_semantic_recall', '', extension_prompt_types.IN_PROMPT, 0);
        summaryPending = false; // 换聊天后，上个聊天挂起的待总结作废，避免给新聊天乱补一轮
        setTimeout(() => {
            activateCharacter();
            updatePromptInjection();
            scheduleHideSync();
            applyCensorAll();
            renderMemories();
            renderTimeAxis();
            renderPeople();
            renderBlockedWords();
            renderInstructions();
            renderForeshadows();
            renderStorylines();
            renderChecks();
            renderCharBinding();
            renderRecall();
        }, 150);
    });

    // 屏幕尺寸变化（转屏/键盘）时重新定位面板
    $(window).on('resize.st-sd', fitPanelToViewport);
    $(window).on('orientationchange.st-sd', () => setTimeout(fitPanelToViewport, 300));

    renderMemories();
    renderTimeAxis();
    renderPeople();
    renderBlockedWords();
    renderInstructions();
    renderForeshadows();
    renderStorylines();
    renderChecks();
    renderCharBinding();
    initUpdateReminder();
});

// ST 自动更新扩展后会调用 manifest.hooks.update 指向的这个函数（此时新代码已 git pull 到磁盘），
// 在这里刷新页面以加载新版本，无需手动刷新。
export function reloadOnUpdate() {
    toastr.info('Serendipity 已更新，正在刷新页面以应用新版本...', undefined, { timeOut: 1500 });
    const doReload = async () => {
        // 有长任务在跑（生成剧情摘要 / 自动总结）时先别刷新，等它跑完再刷，避免打断浪费额度
        if (isCompressing || isSummarizing) {
            setTimeout(doReload, 1500);
            return;
        }
        // 刷新前先把尚未落盘的记忆/设置立刻保存：本地 saveSettings 走的是防抖保存(setTimeout)，
        // 刷新会直接丢弃还没触发的防抖，导致每次更新都丢掉最近一两轮刚总结出的记忆。
        try { await saveSettingsImmediate(); } catch (e) { console.warn('[Serendipity] 刷新前保存失败：', e); }
        location.reload();
    };
    setTimeout(doReload, 1500);
}
