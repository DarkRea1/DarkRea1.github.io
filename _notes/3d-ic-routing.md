---
hide_from_home: true
title: "三维 IC 跨片布线：七篇论文阅读笔记"
description: "从四层晶圆堆叠读到热点预测，追踪一条线网在哪里跨片、由谁决定，以及如何验证。"
---

# 三维 IC 跨片布线：七篇论文阅读笔记

假设一条线网要把上片的输出接到下片的两个输入。直觉上，可以在离上片输出最近的地方跨片。可如果下片正对的位置恰好挡着一个宏单元呢？如果相邻线网也想用同一个端子呢？七篇论文可以围绕这个小例子连起来读。前两篇说明物理上能怎么连、实验上能测什么，中间四篇逐步放开算法能做的决定，最后一篇讨论机器学习可以在哪一步介入。

## 中文对照

[工艺、基准与布局]({{ '/notes/3d-ic-routing/translation-foundations/' | relative_url }}) · [端子分配、布线与预测]({{ '/notes/3d-ic-routing/translation-routing/' | relative_url }})

Open3DBench 附摘要和第 IV-F 节译文。其余六篇各附中文题名、短句节译和方法或实验导读。

## 1. 四层晶圆堆叠：先画出一条跨片连接

[中文对照]({{ '/notes/3d-ic-routing/translation-foundations/' | relative_url }}#wafer-stacking)

**C. L. Lu 等，VLSI Symposium 2023**  
*4-Layer Wafer on Wafer Stacking Demonstration with Face to Face/Face to Back Stacked Flexibility Using Hybrid Bond/TSV-Middle for Various 3D Integration*

**总结。** 作者在 12 英寸晶圆上演示四层堆叠，结合混合键合和穿硅通孔（TSV），研究面对面（F2F）和面对背（F2B）两种朝向。混合键合焊盘在两片的界面处建立接触，TSV 则让信号穿过硅体。实验结构有约 23 万个混合键合焊盘和 1.7 万个 TSV。这两个数描述一条连接途中不同位置的资源。

**读后感。** 初读时最值得动手做的是画一张剖面图，用笔沿着金属线走到相邻裸片。画到面对背的界面，就得回答“接到背面以后，怎样走回这一片的正面金属层？”这个问题。带着这张图去读后面的布线算法，会自然地追问图中的每一条垂直边代表哪种结构，以及哪些位置真的能通过。[论文](https://doi.org/10.23919/VLSITechnologyandCir57934.2023.10185308)

## 2. Open3DBench：先知道怎么算布得好

[中文对照]({{ '/notes/3d-ic-routing/translation-foundations/' | relative_url }}#open3dbench)

**Yunqi Shi 等，arXiv 2025，2026 年修订**  
*Open3DBench: Open-Source Benchmark for 3D-IC Backend Implementation and PPA Evaluation*

**总结。** 作者基于 OpenROAD-flow-scripts，把三维分片、布局、布线、寄生电阻电容提取和热仿真连成一套可复查的流程。他们用两种布局策略展示了这套流程的价值：一种强调宏单元的规则排列，另一种联合调整两片上的位置以缩短连线。论文观察到，线长更短的布局未必能得到更好的功耗、性能和面积（PPA）结果。

**读后感。** 我会先看流程图，再沿着一个设计从布局结果读到时序报告。总线长统计的是所有线网，一条关键路径只经过其中一小部分，二者完全可能朝不同方向变化。这也是把本文排在算法之前的原因：看到后文的“改善 5%”，先问清它量的是哪一步的什么变化。[论文](https://arxiv.org/abs/2503.12946) · [代码与数据](https://github.com/lamda-bbo/Open3DBench)

## 3. 异构双片布局：端子应该跟谁一起移动？

[中文对照]({{ '/notes/3d-ic-routing/translation-foundations/' | relative_url }}#mixed-size-placement)

**Yan-Jen Chen 等，DAC 2024**  
*Mixed-Size 3D Analytical Placement with Heterogeneous Technology Nodes*

**总结。** 两片采用不同工艺时，同一个网表分到哪一片，会改变该片的面积压力。作者先分割网表，再用适配两侧工艺的密度惩罚项布局宏单元和标准单元，随后联合优化单元与混合键合端子（HBT）的位置。在 ICCAD 2023 含宏单元的三维布局竞赛用例上，作者报告其布局结果在全部用例中优于参赛方案。

**读后感。** 回到开头的例子：只要下片的宏单元还能移动，“端子应该放在哪里”就没有脱离布局的唯一答案。这让我更在意比较实验的起点。如果两个布线器各自拿到不同布局，最后少绕的那段线，可能在布线开始前就已经省下来了。[论文](https://doi.org/10.1145/3649329.3657370)

## 4. BTAssign：布局固定以后，只改端子能省下多少线？

[中文对照]({{ '/notes/3d-ic-routing/translation-routing/' | relative_url }}#btassign)

**Liu 等，ISPD 2024**  
*Routing-aware Legal Hybrid Bonding Terminal Assignment for 3D Face-to-Face Stacked ICs*

**总结。** 固定分片与布局后，每条跨片线网都要取得合法端子，多条线网还可能争用同一位置。作者将其建模为广义分配问题，用迭代分治兼顾合法性与布线代价。作者用六个开源电路和三种布局方案组成 18 个测试实例。相对 viaLegal，论文报告 FastRoute 布线线长改善约 1%–5%。

**读后感。** 这篇把一个容易讲清楚的直觉变成了可检验的问题。假设甲、乙都想用端子 A，甲改用 B 只需多走一小段，乙改用 B 却要绕开整个宏单元。那么谁先到 A 对总线长很重要。我会优先复现这篇：固定输入布局和后端，只替换分配器，就能追踪改善具体来自哪些线网。[论文](https://doi.org/10.1145/3626184.3633322) · [实现](https://github.com/Lusica1031/BTAssign)

## 5. H3D：允许布线器决定在哪里跨片、跨几次

[中文对照]({{ '/notes/3d-ic-routing/translation-routing/' | relative_url }}#h3d)

**Yuxuan Zhao 等，ICCAD 2025**  
*H3D: Heterogeneous Resources Aware Global Router for Face-to-Face Bonded 3D ICs*

**总结。** H3D 把片内金属资源与界面上的合法 HBT 放进同一张异构网格。对连接多个引脚的 Steiner 树，作者用动态规划压缩冗余端子，再调整端子位置以缩短路径。表 III 中，相对加入端子合法化和受影响线网重布步骤的 CUGR 2.0，H3D 的布后线长减少 12%，HBT 数量减少 25%。

**读后感。** 我最喜欢的是表 IV 的间距实验。端子间距从 3 μm 缩至 2 μm 时，同一算法的归一化布后线长降至 95.0%，端子数却升至 109.1%。这和表 III 放在一起很有意思：给定同样资源时，可以删掉冗余的跨片连接；界面变密以后，多跨一次又可能值得。读到这里，“端子越少越好”就变成了更具体的问题：多用这一个端子，省掉了哪一段绕线？[论文，重点看表 III、IV](https://www.cse.cuhk.edu.hk/~byu/papers/C297-ICCAD2025-3DRoute.pdf)

## 6. DRG-3D：什么时候值得借另一片的金属层？

[中文对照]({{ '/notes/3d-ic-routing/translation-routing/' | relative_url }}#drg-3d)

**Yuan-Hsiang Lu 等，ASP-DAC 2026**  
*Differentiable Tier Assignment for Timing and Congestion-Aware Routing in 3D ICs*

**总结。** 作者把候选拓扑、走线方式和裸片选择表示成有向无环图，在 GPU 上用梯度优化拥塞溢出、线长、片内过孔和跨片过孔的代价，再提取每条线网的裸片分配，引导后端布线。相对 Pin-3D 流程，作者报告布线溢出的最大降幅为 8.37%。这一数字对应最佳改善幅度。

**读后感。** 读这篇时，我会在纸上比较两条路：留在原片，要挤过一段拥塞通道；借另一片，要付出去和回的跨片代价。DRG-3D 的目标函数让这种取舍可以算出来。它也给学习式方法出了道好题：如果换上学习模型，应给它完全相同的候选路径，再看它能否选得更好。否则，扩大候选集本身就可能解释收益。[论文](https://doi.org/10.1109/ASP-DAC66049.2026.11420682) · [作者报告](https://www.aspdac.com/aspdac2026/archive/pdf/3E-5.pdf)

## 7. RouteNet：如果只能检查少数区域，先看哪里？

[中文对照]({{ '/notes/3d-ic-routing/translation-routing/' | relative_url }}#routenet)

**Zhiyao Xie 等，ICCAD 2018**  
*RouteNet: Routability Prediction for Mixed-Size Designs Using Convolutional Neural Network*

**总结。** 这是一项二维布局工作。作者用卷积网络读取含宏单元的布局特征，估计整体可布线性，并定位详细布线后可能发生设计规则违规的热点。表 4 最值得细读：在五个二维设计上，平均误报率同为 0.46% 时，全局布线估计找回约 41% 的热点，RouteNet 找回约 62%，相差 21 个百分点。

**读后感。** 把它放在最后，是因为读过前六篇才容易说清楚“三维热点预测”到底多了什么信息。我会从一项小实验开始：对同一布局分别提供逐片特征、再增加对齐后的对侧布局和端子占用，在从未参与训练的电路上比较热点召回率。随后只允许两种方法各挑同样数量的区域重布，数一数实际消除了多少违规。前一步检验模型看得准不准，后一步才回答这些预测是否值得布线器采用。[论文，重点看表 4](https://zhiyaoxie.com/files/ICCAD18_RouteNet.pdf)

## 读完以后，再看最初那条线网

如果只精读两篇，我会连着读 **BTAssign 和 H3D**。在一张纸上画两颗裸片、三个引脚和几个合法端子。第一遍先圈定端子，再用线把引脚连起来；第二遍允许自己一边画树一边换端子。两张图出现差别的地方，就是“在哪一步决定跨片位置”产生实际影响的地方。最后再翻回 Open3DBench：把纸面上的优势交给相同的详细布线和时序分析流程，看看它还能保留多少。
