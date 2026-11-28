# MathScript

**Crowdsourced handwritten mathematical symbol dataset and recognition system**

![Python](https://img.shields.io/badge/Python-3776AB?logo=python&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?logo=react)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-3ECF8E?logo=supabase&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)

## Overview

MathScript is a machine learning project focused on recognizing isolated handwritten mathematical symbols using a custom, crowdsourced dataset. Instead of relying exclusively on existing datasets, MathScript provides a web platform for collecting, validating, reviewing and exporting handwritten samples from multiple contributors.

The project aims to study how classical machine learning and deep learning architectures perform on mathematical symbols written by different people using mouse, touch and other pointer input.

**Project status:** The data collection platform is deployed on Render. Dataset collection is the current phase; model training and evaluation are planned.

**Live demo:** https://mathscript-tjqj.onrender.com/

## Objectives

- Build an original, labelled dataset of 40 mathematical symbol classes.
- Collect diverse handwriting samples through a mobile-friendly web interface.
- Maintain class balance and review sample quality before training.
- Compare classical machine learning and deep learning approaches.
- Evaluate generalization to previously unseen writers.
- Integrate the trained classifier into a real-time recognition interface.

## Features

### Contributor platform

- Interactive drawing canvas with mouse and touch support.
- Symbol names displayed alongside the target glyph to reduce ambiguity.
- Automatic server-side labelling using assigned drawing tasks.
- Anonymous contributor identifiers retained in browser local storage.
- Balanced symbol assignment based on personal and global contribution counts.
- Clear, skip and submit controls.
- Blank-image, duplicate-image and upload validation.
- Contributor consent before registration.

### Administration

- Shared-key protected administration dashboard.
- Class-wise counts of pending, approved and rejected samples.
- Image inspection, approval and rejection.
- Contributor deletion by writer ID.
- ZIP export of approved samples with metadata and class mapping.

### Infrastructure

- PostgreSQL metadata storage and private Supabase object storage.
- FastAPI REST backend and React frontend.
- Environment-based configuration and database connection pooling.
- Docker-based deployment on Render with a single web origin.
- In-memory rate limiting, authentication attempt limiting and security headers.

## Supported symbols

| Category | Symbols | Count |
|---|---|---:|
| Digits | 0, 1, 2, 3, 4, 5, 6, 7, 8, 9 | 10 |
| Arithmetic | +, −, ×, ÷ | 4 |
| Comparison | =, ≠, ≈, <, >, ≤, ≥ | 7 |
| Greek letters | α, β, γ, δ, θ, λ, μ, π, σ, ω | 10 |
| Calculus and other operators | ∫, ∂, ∇, ∑, ∏, √, ∞, ± | 8 |
| Set theory | ∈ | 1 |
| **Total** | | **40** |

Class IDs range from 0 to 39 in the order shown above. Preserve these IDs when extending the project. MathScript currently targets isolated symbols, not complete equations or mathematical expression parsing.

## System architecture

```mermaid
flowchart TD
    U[Contributors: laptop or mobile] --> F[React drawing interface]
    A[Administrator] --> F
    F --> B[FastAPI backend]
    B --> V[Task assignment and validation]
    V --> P[(Supabase PostgreSQL)]
    V --> S[Private Supabase Storage]
    P --> E[Review and approved dataset export]
    S --> E
    E --> R[Image preprocessing]
    R -.-> M[Planned ML training and evaluation]
    M -.-> I[Planned recognition interface]
```

React and FastAPI are hosted together on Render. During local development, Vite proxies `/api` requests to FastAPI. In production, FastAPI serves the compiled React application and API on the same origin.

## Technology stack

| Layer | Technology |
|---|---|
| Frontend | React, Vite, HTML Canvas, CSS |
| Backend | Python, FastAPI, Uvicorn |
| Database | Supabase PostgreSQL, psycopg |
| Object storage | Supabase Storage |
| Image processing | Pillow |
| Deployment | Docker, Render |
| Planned ML stack | NumPy, pandas, scikit-learn, PyTorch, Matplotlib |

## Dataset collection workflow

1. A participant accepts the contribution consent notice and receives a writer ID.
2. The backend assigns a target symbol and a task ID.
3. The participant draws the requested symbol and submits a PNG image.
4. The backend validates the image and task, detects exact duplicates and assigns the label.
5. Metadata is recorded in PostgreSQL and the image is stored in the private `mathscript-images` bucket.
6. An administrator reviews the submission and approves or rejects it.
7. Approved samples are exported for preprocessing and model training.

### Balanced symbol selection

The backend prioritizes the symbol with the fewest non-rejected submissions from the current writer, then the fewest non-rejected submissions globally, using randomness to break ties. This encourages coverage across classes and writers, but does not guarantee exact global balance under concurrent submissions, skips or rejections.

### Collection targets

| Milestone | Writers | Samples per class per writer | Total images |
|---|---:|---:|---:|
| Pilot | 5 | 5 | 1,000 |
| Initial dataset | 20 | 5 | 4,000 |
| Intermediate | 40 | 5 | 8,000 |
| Target | 60 | 5 | 12,000 |

These are proposed targets, not current dataset statistics. Prioritize writer diversity and approved sample quality over raw image count.

## Database and storage

| Table | Purpose |
|---|---|
| `writers` | Contributor identifiers and consent timestamps |
| `tasks` | Assigned class labels and task usage state |
| `samples` | Sample IDs, writer IDs, labels, input method, digest, review status and creation time |

Images are stored separately as PNG objects in the private `mathscript-images` bucket. Each object filename corresponds to a sample ID.

## Dataset format

The admin export contains approved samples only:

```text
mathscript-dataset/
├── images/
│   ├── 0/
│   │   └── <sample_id>.png
│   ├── 1/
│   └── ...
├── metadata.csv
└── class_mapping.json
```

`metadata.csv` contains the following fields:

| Field | Description |
|---|---|
| `path` | Relative image path |
| `class_id` | Numerical class label |
| `symbol` | Mathematical symbol |
| `writer_id` | Pseudonymous contributor identifier |
| `input_method` | Recorded pointer input method |
| `created` | Submission timestamp |

Review metadata for privacy before releasing a public dataset; remove unnecessary timestamps and remap contributor identifiers if appropriate.

## Project structure

```text
Directory structure:
└── MathScript/
    ├── backend/
    │   ├── main.py
    │   ├── preprocess.py
    │   ├── requirements.txt
    │   ├── schema.sql
    │   └── security.py
    ├── Dockerfile
    ├── frontend/
    │   ├── index.html
    │   ├── package-lock.json
    │   ├── package.json
    │   ├── src/
    │   │   ├── main.jsx
    │   │   └── style.css
    │   └── vite.config.js
    ├── README.md
    └── render.yaml
```

## Local installation

### Prerequisites

- Python 3.12 (matches the Docker runtime)
- Node.js 22 and npm (matches the Docker build)
- Git
- A Supabase project

Clone your repository and navigate to its root directory.

### 1. Configure Supabase

1. Create a project at [Supabase](https://supabase.com/).
2. Run `backend/schema.sql` in the SQL Editor.
3. Verify the three database tables and private `mathscript-images` bucket.
4. Obtain the PostgreSQL Session pooler connection URI from **Connect** and the project URL and legacy `service_role` key from the project dashboard.
5. Replace the password placeholder in the URI with the URL-encoded database password and use `sslmode=require`.

### 2. Configure and start the backend

Windows PowerShell:

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

Fill in `backend/.env`:

```dotenv
DATABASE_URL=postgresql://postgres.PROJECT_REF:ENCODED_PASSWORD@POOLER_HOST:5432/postgres?sslmode=require
SUPABASE_URL=https://PROJECT_REF.supabase.co
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY
ADMIN_KEY=YOUR_SECURE_ADMIN_KEY
```

Generate an admin key (at least 24 characters are required):

```powershell
python -c "import secrets; print(secrets.token_urlsafe(32))"
```

Encode the database password if needed:

```powershell
python -c "from urllib.parse import quote; from getpass import getpass; print(quote(getpass('Database password: '), safe=''))"
```

Start the backend:

```powershell
python -m uvicorn main:app --reload
```

Health endpoint: `http://localhost:8000/health`.

### 3. Configure and start the frontend

Open another terminal from the project root:

```powershell
cd frontend
npm ci
```

Configure `frontend/.env` (copy `.env.example` if needed):

```dotenv
VITE_API_URL=/api
API_PROXY_TARGET=http://127.0.0.1:8000
VITE_CONTACT=Contact the project maintainer at YOUR_PUBLIC_CONTACT
```

Use a real public contact address before collecting data. Frontend environment variables are public build-time configuration; never store secrets in them.

```powershell
npm run dev
```

Open `http://localhost:5173`. For mobile testing, connect the phone to the same Wi-Fi network and open the Network URL printed by Vite. Allow the development server through the private-network firewall if required.

## Deployment on Render

MathScript uses a multi-stage Docker build to compile the frontend and run the FastAPI backend in a single service.

1. Push the project to GitHub without committing credentials or local datasets.
2. In Render, create a **Web Service** connected to the repository.
3. Select Docker as the runtime and the repository root as the build context.
4. Configure `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `ADMIN_KEY` as server-side environment variables.
5. Ensure the public contact information is present in the frontend build configuration.
6. Deploy and configure `/health` as the health check path.
7. Test the public URL on desktop and mobile, including submissions, review and export.

The included `render.yaml` is an alternative Blueprint configuration. Hosting plan availability, account verification, quotas and cold starts depend on the provider.

## Image preprocessing

After downloading and extracting an approved dataset export, run from the project root using the backend Python environment:

```bash
python backend/preprocess.py extracted_dataset processed_dataset
```

The preprocessing script converts images to grayscale, inverts the white background to black, crops the symbol bounding box, resizes it proportionally to fit within 56 × 56 pixels and centers it on a 64 × 64 canvas. It preserves the dataset directory layout and copies the metadata and class mapping files.

## Machine learning methodology (planned)

### Exploratory data analysis

Analyze class distribution, writer diversity, input methods, image dimensions, review outcomes and visually ambiguous classes.

### Train, validation and test split

Split by `writer_id`, not randomly by image. No writer should appear in more than one partition. Check class coverage in each partition and apply augmentation only to training images to prevent data leakage.

### Model experiments

| Model | Purpose |
|---|---|
| HOG + SVM | Classical machine learning baseline |
| Custom CNN | Deep learning baseline |
| ResNet | Residual architecture comparison |
| Vision Transformer | Attention-based architecture experiment, subject to dataset size |

Evaluate accuracy, macro precision, macro recall, macro F1-score, per-class recall and confusion matrices. Compare performance on unseen writers, and document training configurations and limitations. No model performance results are available yet.

## Security, privacy and limitations

- Keep backend credentials out of Git and frontend code.
- The storage bucket is private; administrative operations require a shared secret.
- Database row-level security is enabled; privileged backend access must remain server-side.
- Consent is recorded during registration. Obtain appropriate consent for any public dataset release and provide a deletion/contact process.
- Contributor IDs are pseudonymous, not proof of unique human identities or complete anonymity.
- Rate limiting is in-memory and resets on restart. Verify proxy IP handling and use a shared limiter if scaling to multiple instances.
- Database and object storage operations are not atomic across services; periodically reconcile orphaned objects and missing images.
- Large synchronous exports may hit hosting timeouts. Automated backups and large-scale load testing remain operational tasks.
- Deletion cannot recall copies of a dataset already distributed publicly.

## Roadmap

- [x] Define the symbol classes and dataset collection strategy
- [x] Build the contributor interface and admin dashboard
- [x] Add mobile support and symbol names
- [x] Integrate Supabase PostgreSQL and private image storage
- [x] Implement dataset review, export and preprocessing utilities
- [x] Deploy the data collection platform on Render
- [ ] Collect and review a diverse dataset
- [ ] Perform exploratory data analysis
- [ ] Train and evaluate baseline models
- [ ] Compare various approaches
- [ ] Integrate real-time symbol recognition
- [ ] Publish the dataset and experimental results

## Contributing

Handwriting contributions are welcome through the deployed website. Draw the requested symbol naturally and submit one symbol at a time. For software improvements, open an issue or submit a pull request. Do not include credentials, private participant data or unapproved samples in contributions.

> [!NOTE] MathScript is hosted on Render's free-tier web service. The initial page load may take longer due to server cold starts. Thank you for your patience!
