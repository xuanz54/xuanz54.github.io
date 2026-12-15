---
title: GPT-6.3 Astra 测评：跑分、成本与实际表现
date: 2026-12-15
categories:
  - 科技
tags:
  - AI
---

GPT-6.3 Astra 这次升级，最值得看的是复杂编程任务的成本。按 OpenAI 的 Terminal-Bench 4.1 发布数据，它比 Claude Fable 5.2 高 **1.5 个百分点**，单任务成本约为后者的 9%。换到另一套编程题，Fable 又反超了。下面用公开跑分和第三方案例，看看 Astra 的优势究竟在哪。

<a href="/images/posts/gpt-6-3-astra/astra-cover.webp"><img src="/images/posts/gpt-6-3-astra/astra-cover.webp" alt="GPT-6.3 Astra 封面，蓝色光束中的火箭" width="1674" height="940" style="width:75%;max-width:1674px;height:auto;display:block;margin:1.5em auto;"></a>

## 编程跑分：领先多少，花了多少

Terminal-Bench 4.1 考的是模型能否在终端里完成任务。Astra 得分 67.3%，Claude Fable 5.2 和 Opus 5.5 均为 65.8%，Gemini 4 Neon 为 61.2%。Astra 每题花费 **4.40 美元**，Fable 为 **49.98 美元**。到了 FrontierCode-AA 2.0，Fable 以 48.8% 小幅领先 Astra 的 48.4%。代码迁移则是 Astra 的强项，89.6% 对 Fable 的 85.8%。这些是各测试中的平均成本，实际项目的账单还取决于上下文长度、工具调用和重试次数。[OpenAI 发布数据](https://openai.com/index/introducing-gpt-6-3-astra/)

<a href="/images/posts/gpt-6-3-astra/benchmark-comparison.webp"><img src="/images/posts/gpt-6-3-astra/benchmark-comparison.webp" alt="OpenAI 发布的基准对比表，列出 Astra、两款 Claude 和 Gemini 的成绩及每题成本" width="2445" height="1840" loading="lazy" style="width:75%;max-width:2445px;height:auto;display:block;margin:1.5em auto;"></a>

跟上一代比，Artificial Analysis 的综合指数给 6.3 Astra（Max）**64 分**，6.2 Astra（Max）是 **62 分**，Fable 5.2 约 **65 分**。同一个 6.3 模型切到 Medium 是 **57 分**，平均每题用时约 **2.2 分钟**，而 Max 约 **11.9 分钟**。这组数据更适合用来选档：如果任务有明确的测试用例，可以先跑一轮 Medium，再看是否值得加大推理预算。[第三方横评](https://artificialanalysis.ai/articles/gpt-6-3-astra-new-number-two-intelligence) · [各档耗时](https://artificialanalysis.ai/models/gpt-6-3-astra)

## 第三方案例：浏览器 3D 游戏

零度博客给 Astra 一份详细的 Three.js / WebGL2 需求，要求生成可在浏览器运行的 3D 游戏《黑色地平线》。作者报告几分钟出了成品，并公开了演示页面。截图里可以看到第一人称视角、工业场景、光照和 HUD。这个案例展示了模型交付可运行原型的能力。要比较两个模型的工程质量，还需要用同一份提示词核对帧率、功能覆盖和后续修改是否引入回归。[零度博客案例](https://www.freedidi.com/26331.html)

<a href="/images/posts/gpt-6-3-astra/black-horizon.webp"><img src="/images/posts/gpt-6-3-astra/black-horizon.webp" alt="零度博客的《黑色地平线》浏览器演示截图，显示第一人称视角、工业场景和 HUD" width="2560" height="1439" loading="lazy" style="width:75%;max-width:2560px;height:auto;display:block;margin:1.5em auto;"></a>

## 多模态、长任务与价格

6.3 Astra 可以直接分析录音里的停顿、重叠说话和环境声，也可以对照视频里的动作与声音。比如检查产品演示时，可以定位旁白和画面操作不同步的片段。持续推理模式则允许模型多轮调用工具、检查结果和重试。Responses API 的测试版对单次任务最多给 **24 小时**，实际效果仍要看任务能否验证，以及多跑几轮值不值额外的 token。[OpenAI 功能说明](https://learn.chatgpt.com/docs/whats-new/gpt-63-astra)

API 上下文窗口为 **105 万 token**，单次最多输入 **92.2 万**、输出 **12.8 万**。标准报价与 6.2 Astra 相同，每百万文本 token 输入 **8 美元**、缓存输入 **0.40 美元**、输出 **40 美元**。输入超过 **27.2 万 token** 时，整次请求按长上下文价格计费，普通输入和输出分别涨到 **16／60 美元**。[API 模型规格与价格](https://developers.openai.com/api/docs/models/gpt-6.3-astra)

## 结论

代码迁移、复杂脚本和有测试兜底的工程任务，是 6.3 Astra 最值得试的场景。和 6.2 相比，综合跑分涨幅有限，实际价值更容易体现在完成同一项任务所需的时间与成本。做选型时，拿几道自己的任务测**通过率、总耗时和总费用**，比只比 Max 跑分更有说服力。
