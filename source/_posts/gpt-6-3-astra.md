---
title: GPT-6.3 Astra：当 AI 有时间回头检查自己的答案
date: 2026-12-15
categories:
  - 科技
tags:
  - AI
---

一座排干了水的游泳馆，池底还留着几汪积水。光从高窗斜落，积水里能看见窗拱的倒影。走到一扇窗下，倒影却像缺了几块砖，露出几片生硬的暗方块。这是 OpenAI 开发者 Thomas Ricouard 在浏览器演示 Afterlight 中遇到的一个问题。他发给 Astra 一张截图，以为是光照出了错。

<a href="/images/posts/gpt-6-3-astra/afterlight-pool.webp"><img src="/images/posts/gpt-6-3-astra/afterlight-pool.webp" alt="Afterlight 官方画面，高窗照亮废弃游泳馆，池底留有积水" width="1920" height="1080" style="width:75%;max-width:1920px;height:auto;display:block;margin:1.5em auto;"></a>

## 给试错留一点时间

2026 年 12 月 11 日，OpenAI 开始在 ChatGPT、Codex 和 API 推出 GPT-6.3 Astra。它可以直接分析录音里的语气、停顿和重叠的声音，也能对照视频里的动作和声音。对开发者而言，这意味着描述一个故障时，可以把故障发生的过程也交给模型。一张截图能告诉它是哪扇门，一段视频还能告诉它灯在穿过门槛的哪一刻闪了一下。

我更感兴趣的是持续推理模式。它让模型在同一项任务里检查进度、换一种办法，并继续验证。在 Responses API 中，这项功能处于测试阶段，单次请求最长可运行 24 小时，消耗的 token 也可能明显增加。多出来的时间，只有在能拿到新证据时才值得花。程序跑一遍、画面看一眼、同一处故障换个角度再验一次，每一步都有机会推翻上一步的判断。

## 倒影缺掉的那几块

Astra 根据截图找到了窗边的暖气片，复现了那一幕。问题出在地板下面：混凝土地基的顶面和地板一样高，渲染器无法稳定判断该画哪一层，这叫深度冲突（z-fighting）。Astra 把地基降了一点，再从三个位置检查倒影。用户看见的是反射破了几个洞，模型最后改动的地方却藏在地板底下。

顺着窗户在地板上的倒影看。第一张里，反光中间断成几块深色方格。第二张换回了连续的倒影。

<a href="/images/posts/gpt-6-3-astra/reflection-before.webp"><img src="/images/posts/gpt-6-3-astra/reflection-before.webp" alt="Afterlight 修复前，窗户倒影出现深色方块" width="1120" height="623" loading="lazy" style="width:75%;max-width:1120px;height:auto;display:block;margin:1em auto;"></a>
<a href="/images/posts/gpt-6-3-astra/reflection-after.webp"><img src="/images/posts/gpt-6-3-astra/reflection-after.webp" alt="Afterlight 修复后，同一视角的窗户倒影恢复连续" width="1120" height="623" loading="lazy" style="width:75%;max-width:1120px;height:auto;display:block;margin:1em auto;"></a>

这比漂亮的成品更能说明问题。假如模型顺着「光照有错」的直觉去调亮度，那些方块也许会变淡，几层表面仍旧挤在原处。三个观察位置的意义，在于让修复离开那张最初的截图，到别的视角里也经得住看。OpenAI 公开的是一次成功的演示，离开这座泳馆，同样的办法仍需要工具、能复现的线索和清楚的验收条件。

## 把时间交给它，把判断留给自己

持续工作也会放大一个很普通的问题：如果目标说得含糊，模型可能认真地修好一件你原本不打算修的东西。拿代码来说，「把页面再优化一下」可以让它忙上很久。若把要求说成「复现手机上按钮被遮住的问题，修完后验证两种屏幕宽度」，你就有了一个可以亲手复核的结果。

再回到那几块缺失的倒影。开发者可以把排查交给 Astra，回来后只需要走下台阶，换个位置，再看一眼池底。AI 省下的时间，也许就该花在这一步：走到答案旁边，看看它换个角度还站不站得住。
