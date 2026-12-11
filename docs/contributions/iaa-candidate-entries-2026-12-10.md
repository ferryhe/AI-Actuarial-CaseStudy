# Proposed IAA Actuarial AI Case Study Catalog entries

Review date: 2026-12-10. Five external-reference drafts for the IAA catalog, not submissions or endorsements. Dates identify the source publication or reviewed repository revision; insert under the appropriate year after checking the IAA catalog and contribution guide. Original summaries; no third-party code or data copied.

## 2026

### AI Risks in the Actuarial Profession: Insights from Senior Leaders in Phase 1 of the Foresight Project
- **Author:** Kun Zhao, Alexander K Saeri, Peter Slattery, Neil Thompson
- **Date:** 2026-12-02
- **Resources:** [SOA report](https://www.soa.org/resources/research-reports/2026/ai-risks-actuarial-profession/), [MIT overview](https://airisk.mit.edu/blog/ai-risks-in-the-actuarial-profession-insights-from-senior-leaders)
- **Type:** White Paper
- **Level:** 🟨🟨⬜ Advanced
- **Field:** General
- **Primary Topics:** `AI Governance`, `Actuarial Judgement`, `AI Risk Management`, `Professional Education`
- **Secondary Topics:** `Human Oversight`, `Model Risk`, `Data Privacy`, `Workforce Development`
- **Language(s):** English
- **Programming Language(s):** –
- **Methods and/or Models:** Exploratory interviews with 13 senior actuarial leaders and qualitative thematic analysis of adoption, oversight, risks and skills.
- **Notes:** SOA webpage date used; suggested citation dates the report August 2026, and the MIT overview is dated October 21. This is phase-one qualitative evidence, not a representative survey or a predictive-model benchmark. Interview transcripts, reusable analysis code and redistribution rights have not been verified.
- **Abstract/Summary:**
    The SOA–MIT FutureTech research examines organizational risks and challenges in actuarial AI adoption through interviews with experienced leaders. It provides a starting point for governance, oversight and professional education, while the exploratory design limits generalization.
<br>

### TabPFN for Actuarial Tasks — In-Domain Fine-Tuning and Actuarial Baseline Evaluation
- **Author:** IFoA Actuarial Data Science Working Party (ADSWP), project contributors
- **Date:** 2026-11-29
- **Resources:** [Research repository](https://github.com/IFoA-ADSWP/tabular-foundation-model), [Results matrix](https://github.com/IFoA-ADSWP/tabular-foundation-model/blob/main/docs/shared/FINETUNING_RESULTS_MATRIX.md), [Phase 2 outcome](https://github.com/IFoA-ADSWP/tabular-foundation-model/blob/main/docs/experiments/pilot2-phase2/FINETUNING_PHASE2_OUTCOME.md), [Frequency/severity fair test](https://github.com/IFoA-ADSWP/tabular-foundation-model/blob/main/docs/experiments/fair-test-freq-sev/freq_sev_fair_test_result.md), [Actuarial baseline comparison](https://github.com/IFoA-ADSWP/tabular-foundation-model/blob/main/docs/experiments/fair-test-freq-sev/actuarial_baseline_summary.md), [Running guide](https://github.com/IFoA-ADSWP/tabular-foundation-model/blob/main/docs/RUNNING.md), [Data provenance](https://github.com/IFoA-ADSWP/tabular-foundation-model/blob/main/data/README.md)
- **Type:** Case Study
- **Level:** 🟥🟥🟥 Expert
- **Field:** General
- **Primary Topics:** `Tabular Foundation Models`, `Insurance Pricing`, `Lapse Prediction`, `Model Validation`
- **Secondary Topics:** `TabPFN`, `Fine-Tuning`, `Claim Frequency`, `Claim Severity`, `GLM`, `CatBoost`, `Reproducibility`
- **Language(s):** English
- **Programming Language(s):** Python
- **Methods and/or Models:** Paired raw and in-domain fine-tuned TabPFN v3 comparisons; full-data and matched-budget GLM and CatBoost benchmarks. Repeated stratified lapse holdouts use AUC and Brier safeguards, with log loss where available; frequency/severity use policy-grouped folds, Poisson deviance and log-scale RMSE. The study records effect thresholds, intervals and training-volume sensitivity.
- **Notes:** Research-programme update, not verified as peer-reviewed. MIT code; separate model-weight and dataset terms. Fine-tuning results concern v3, not v3.5. Some capture records are incomplete. Spanish data origin and permissions remain unresolved ([issue #737](https://github.com/IFoA-ADSWP/tabular-foundation-model/issues/737)); a plausible CC BY 4.0 source ([DOI](https://doi.org/10.17632/5cxyb5fp4f.2)) awaits file-level verification. Complements the existing *Is TabPFN the Silver Bullet for Insurance Pricing?* and *Scaling Laws, Tabular Data and Actuarial Ratemaking Models* entries.
- **Abstract/Summary:**
    This working-party study examines whether additional training delivers material actuarial benefits. Fine-tuning yields a small gain on a US lapse target, equivalence on two other lapse targets and improvement on French frequency versus raw TabPFN. French severity deteriorates and Spanish registered tests remain inconclusive. CatBoost outperforms the fine-tuned contender on the four frequency/severity targets when allowed all available training data. These findings separate within-model improvements from evidence for replacing established actuarial methods.
<br>

### Non-Life Pricing Agent — Actuary-Governed GBM-to-GLM Model Development
- **Author:** David Fischer
- **Date:** 2026-09-12
- **Resources:** [Code](https://github.com/fischerdm/nonlife-pricing-agent), [Reviewed README](https://github.com/fischerdm/nonlife-pricing-agent/blob/49fa470c9109fa203f8dd987887131931011065d/README.md), [Demonstration](https://nonlife-pricing-agent.streamlit.app/), [Referenced dataset](https://doi.org/10.17632/sw4jmdb2sm.1)
- **Type:** Case Study
- **Level:** 🟨🟨⬜ Advanced
- **Field:** P&C
- **Primary Topics:** `Agentic AI`, `Insurance Pricing`, `Human-in-the-Loop`, `Interpretable Modelling`
- **Secondary Topics:** `LightGBM`, `GLM`, `Interaction Detection`, `Audit Trail`, `Model Governance`
- **Language(s):** English
- **Programming Language(s):** Python
- **Methods and/or Models:** LLM-assisted feature proposals and categorical grouping, LightGBM and Friedman H-statistics for interactions, and statsmodels GLM fitting with actuary-controlled coefficient approval and refitting. YAML checkpoints and JSONL session logs preserve decisions and model lineage.
- **Notes:** Reviewed README date. MIT prototype, tests and configurations; raw data not bundled and live LLM runs need an Anthropic API key. The example's premium target is not necessarily observed loss cost or technical premium. No independent validation or production deployment claim.
- **Abstract/Summary:**
    This project illustrates how AI can support interpretable non-life pricing development without taking final modelling decisions. Actuaries review the proposed features, interaction terms and fitted coefficients. Checkpoints and audit logs make the workflow inspectable; the case is useful for process governance rather than proof of predictive superiority.
<br>

## 2023

### Privacy Preserving Machine Learning
- **Author:** Daniel Meier, Juan R. Troncoso Pastoriza (paper); the companion repository also credits Michael Mayer
- **Date:** 2023-11-06
- **Resources:** [Paper](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=4595287), [Tutorial](https://github.com/actuarial-data-science/Tutorials/tree/master/15%20-%20Privacy-preserving%20machine%20learning), [Encryption library notice](https://github.com/actuarial-data-science/Tutorials/blob/master/15%20-%20Privacy-preserving%20machine%20learning/NOTICE)
- **Type:** Tutorial
- **Level:** 🟥🟥🟥 Expert
- **Field:** Life, Health
- **Primary Topics:** `Privacy-Preserving Machine Learning`, `Homomorphic Encryption`, `Federated Learning`
- **Secondary Topics:** `Survival Analysis`, `Mortality Modelling`, `Synthetic Data`, `Data Governance`
- **Language(s):** English
- **Programming Language(s):** Python
- **Methods and/or Models:** Synthetic health datasets, conventional and neural survival models, encrypted computation and a static federated mortality-modelling example.
- **Notes:** External reference only. No general root license was identified; the included Tune Insight hefloat library restricts use to the specified academic/non-commercial context and prohibits unauthorized redistribution. Advanced example is static HTML; full reproduction not established.
- **Abstract/Summary:**
    The tutorial connects actuarial life and health modelling with privacy-preserving analytics, illustrating how encrypted computation and federated methods may support collaboration without sharing plaintext data. Its companion materials introduce synthetic health examples and implementation constraints.
<br>

## 2021 and earlier

### The Actuary and IBNR Techniques: A Machine Learning Approach (Tryangle)
- **Author:** Caesar Balona, Ronald Richman
- **Date:** 2020-11-11
- **Resources:** [Paper](https://ssrn.com/abstract=3697256), [Tryangle code](https://github.com/casact/tryangle), [Package](https://pypi.org/project/tryangle/)
- **Type:** Case Study
- **Level:** 🟨🟨⬜ Advanced
- **Field:** P&C
- **Primary Topics:** `Claims Reserving`, `Model Selection`, `Machine Learning`, `IBNR`
- **Secondary Topics:** `Chain Ladder`, `Bornhuetter-Ferguson`, `Cape Cod`, `Cross-Validation`, `Hyperparameter Optimization`
- **Language(s):** English
- **Programming Language(s):** Python
- **Methods and/or Models:** Triangle-aware validation and model selection for conventional development and reserving methods, with scikit-learn and chainladder integration.
- **Notes:** SSRN posting date; historical reference, not a 2026 release. MPL-2.0 companion code; verify sample-data terms. Last repository update in 2023; Python requirements differ between README and package metadata, and dependencies constrain pandas and chainladder. No independent execution performed.
- **Abstract/Summary:**
    This work reframes conventional IBNR technique selection as a supervised-learning problem, evaluating development and reserving specifications against held-out historical development. Tryangle demonstrates model selection and optimization with familiar machine-learning tooling, without requiring a generative model or neural reserving architecture.
<br>

## Proposed cross-reference update

After acceptance of the IFoA entry, consider a cross-reference in the existing Silver Bullet entry's Notes: See also the IFoA ADSWP [November 2026 fine-tuning and baseline study](https://github.com/IFoA-ADSWP/tabular-foundation-model/blob/main/docs/shared/FINETUNING_RESULTS_MATRIX.md), with distinct experimental designs and model versions.

[Review and outstanding verification gates](review-2026-12-10.md).
