# IAA-AITF contribution review

Use these public sources to evaluate potential contributions. Verify overlap, reproducibility and licensing before proposing an addition.

<!-- BEGIN EDITORIAL REVIEWS -->
## Editorial contribution reviews

- December 11, 2026 · [Two-Stage TabPFN for Zero-Inflated Counts](https://github.com/IFoA-ADSWP/tabular-foundation-model/blob/2b2bf573e65faea7bf6b930e84192762b4d6b29f/docs/experiments/zero-inflation/ZERO_INFLATION_HURDLE_RESULT.md). Update to the existing IFoA research listing based on a synthetic-count experiment. [Full English draft and editorial recommendation](../contributions/two-stage-tabpfn.html).
- December 10, 2026 · [Non-Life Pricing Agent](https://github.com/fischerdm/nonlife-pricing-agent/blob/49fa470c9109fa203f8dd987887131931011065d/README.md). Proposed case study on actuary approvals and model lineage. [Full English draft and editorial recommendation](../contributions/non-life-pricing-agent.html).
- [2026-12-10 — reviewed findings](../contributions/review-2026-12-10.md) · Five proposed additions; five existing duplicates; five held or monitor-only. IFoA data provenance remains unverified. [English candidate entries](../contributions/iaa-candidate-entries-2026-12-10.md).
<!-- END EDITORIAL REVIEWS -->

## Current review list (unreviewed discovery list)

- [Non-life pricing prototype keeps actuary approvals in the modeling workflow](<https://github.com/fischerdm/nonlife-pricing-agent>) · Non-Life Pricing Agent. A prototype uses a boosted model to identify candidate interactions and fits an interpretable GLM, with human review of features, terms, and coefficients.
- [DAV notebooks connect claims automation with product governance](<https://github.com/DeutscheAktuarvereinigung/2026_CADS_Completion_Best_Notebooks>) · DAV AI Claims Handling Notebooks. The winning CADS training notebooks provide German-language examples on using AI in claims handling and evaluating benefits to policyholders.
- [CAS-supported health claims study publishes LLM extraction code](<https://github.com/mdsight/llm-claims-analysis>) · LLM Claims Analysis. The research code takes FHIR-based claim documents through extraction and synthesis of actuarial variables. Public examples use synthetic data.
- [CAS official GitHub joins the actuarial AI monitor](<https://github.com/casact>) · Casualty Actuarial Society on GitHub. The official CAS organization contains research and reusable P&C tools, including Tryangle, Bayesian individual claims code, ActSim, and the chainladder-python baseline.
- [IFoA experiments benchmark TabPFN on actuarial tasks](<https://github.com/IFoA-ADSWP/tabular-foundation-model>) · IFoA Tabular Foundation Model Research. The working party compares TabPFN with actuarial GLM and boosted-tree baselines across lapse and claims tasks. The repository distinguishes results by model version, target, and available data.
- [Mortality experience-study code from the SOA life insurance AI challenge](<https://github.com/Society-of-actuaries-research-institute/ML281-AI-and-Individual-Life-Insurance-Challenge>) · SOA AI and Individual Life Insurance Challenge. The challenge compilation includes agent-led experience analysis, actual-to-expected mortality comparisons, and neural mortality models. The public repository links supporting submissions.
- [Ratemaking benchmark compares scaling across model families](<https://github.com/RonRichman/frmtpl-scaling-laws>) · Actuarial Ratemaking Scaling Laws. The freMTPL2 experiments compare GLMs and multiple neural architectures across training-data sizes using held-out Poisson deviance.
- [Using LLM-extracted features to predict claim costs](<https://github.com/IAA-AITF/Actuarial-AI-Case-Studies/tree/main/case-studies/2025/claim_cost_prediction_with_LLM-extracted_features>) · IAA Actuarial AI Case Studies. An IAA catalog example combines text-derived features with claims severity modeling. A replication should compare against a structured-data baseline and check for leakage.
- [Open actuarial machine-learning tutorials](<https://github.com/actuarial-data-science/Tutorials>) · Actuarial Data Science Tutorials. The repository pairs code and data with work on motor claims, recurrent mortality models, claims text, and calibration. Several tutorials offer starting points for reproducing published actuarial methods.
- [Document-to-Markdown toolkit for actuaries](<https://github.com/IAA-AITF/AI-Tools-for-Actuaries/tree/main/tutorials-and-guides/doc_to_md>) · IAA AI Tools for Actuaries. The IAA tutorial illustrates a document ingestion workflow for scans, PDFs, and Office files. It includes OCR options and benchmarking code for assessing conversion quality.
- [The European Actuary features algorithmic fairness](<https://actuary.eu/new-edition-of-the-european-actuary-issue-48-december-2026>) · The European Actuary. Issue 48 features an article on actuarial responsibilities around bias, discrimination, and fairness in AI.
- [SOA and MIT release interviews on AI risks in actuarial work](<https://www.soa.org/resources/research-reports/2026/ai-risks-actuarial-profession>) · SOA Innovation & Technology Research. The first MIT FutureTech Foresight report draws on interviews with actuarial leaders about AI adoption, oversight and skills. The interviews frame questions for governance and training, with a broader survey planned.
- [Evaluating AI output as a core actuarial skill](<https://www.actuaries.asn.au/research-analysis/actuarial-judgement-ai-evaluation>) · Actuaries Institute Data Science and AI. Fei Huang argues that evaluating AI output is becoming central to actuarial work and discusses how education and industry can build that skill.
- [November Actuarial Intelligence Bulletin](<https://www.soa.org/globalassets/assets/files/resources/research-report/2026/2026-11-ait170.pdf>) · SOA Actuarial Intelligence Bulletin. The November issue covers approaches to AI governance, hallucination testing and legacy code migration. It is a resource for teams deciding how to test and supervise AI-assisted work.
- [CAS AI Primer adds agentic AI and reserving guidance](<https://www.casact.org/article/second-edition-cas-ai-primer-now-available>) · CAS AI Tools and Resources. The second edition expands coverage of model customization and agentic AI. It illustrates how AI could fit into a reserving workflow and discusses validation and professional judgement.

## Upstream catalogs

- [IAA Actuarial AI Case Studies](https://github.com/IAA-AITF/Actuarial-AI-Case-Studies)
- [IAA AI Tools for Actuaries](https://github.com/IAA-AITF/AI-Tools-for-Actuaries)
