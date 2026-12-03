Contract Analyzer is a full-stack AI application that helps people understand legal contracts without a legal background. Upload any contract — typed or scanned — and get a plain-language summary, automatic flags on unusual or risky clauses, and the ability to ask specific questions answered directly from the document's own text. Built with React, FastAPI, PostgreSQL + pgvector, and Groq, it includes real user authentication, streaming AI responses, and OCR support for scanned documents.


## Deploying

See [DEPLOY.md](DEPLOY.md) for a step-by-step deploy to Render (backend +
frontend) with Neon Postgres, plus local setup instructions. The whole
stack is defined in [render.yaml](render.yaml) and runs on free tiers.
