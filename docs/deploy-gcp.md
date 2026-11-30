# Deploying Crestview Underwriting Desk to Google Cloud Run (No `gcloud` CLI Needed)

You do **not** need to install `gcloud` CLI or Docker on your laptop. You can deploy directly from your browser using **Google Cloud Console** (`https://console.cloud.google.com`) and **GitHub**.

Choose **Option 1** (fastest—pure Cloud Console + GitHub auto-deploy) or **Option 2** (GitHub Actions CI/CD using our `.github/workflows/deploy-gcp.yml` file, configured entirely in the browser).

---

## Option 1: Built-in Cloud Run + GitHub Auto-Deploy (Simplest — No Keys or Secrets)

Google Cloud Run can connect directly to your GitHub repo, detect our [Dockerfile](file:///c:/Users/v69-labuser433619/Desktop/crestview-app/Dockerfile), create Artifact Registry automatically, and redeploy on every `git push` to `main`.

1. **Create a GCP Project & Enable Billing**:
   - Open `https://console.cloud.google.com` → click the project dropdown at the top → **New Project** (e.g., `crestview-desk`) → **Create**.
   - Go to **Billing** in the left menu and link a billing account.
2. **Open Cloud Run**:
   - In the top search bar of Cloud Console, search **Cloud Run** → click **Create Service** (or **Deploy container**).
3. **Connect GitHub Repository**:
   - Select **Continuously deploy from a repository (source or function)**.
   - Click **Set up with Cloud Build** → choose **GitHub** → authorize your GitHub account → select `Uday1110/crestview-app`.
   - Branch: `^main$`
   - Build Type: **Dockerfile** (Source location: `/Dockerfile`) → click **Save**.
4. **Configure Service Settings**:
   - **Service name**: `crestview-underwriting-desk`
   - **Region**: `asia-south1 (Mumbai)`
   - **Authentication**: Select **Allow unauthenticated invocations** (so anyone can reach the Crestview sign-in page).
   - Expand **Container(s), Volumes, Networking, Security**:
     - **Container port**: `8080`
     - **Memory**: `512 MiB`
     - **Maximum number of instances**: `1`
     - Under **Variables & Secrets**, add:
       - `DPIA_STATUS` = `pending` *(or `approved` if testing live Gemini)*
       - `PROVIDER_MODE` = `demo` *(or `live` if testing live Gemini)*
       - `GEMINI_PRIMARY_MODEL` = `gemini-3.5-flash-lite`
       - `GEMINI_FALLBACK_MODEL` = `gemini-3.5-flash`
       - `GEMINI_API_KEY` = *(your Gemini API key, optional)*
5. Click **Create**. Wait ~2–4 minutes for Cloud Build to finish, then click the generated `https://crestview-underwriting-desk-...run.app` URL!

---

## Option 2: GitHub Actions CI/CD (Configured via GCP Web Console — No `gcloud` CLI)

If you want GitHub Actions ([deploy-gcp.yml](file:///c:/Users/v69-labuser433619/Desktop/crestview-app/.github/workflows/deploy-gcp.yml)) to run `npm test` before building and deploying:

### 1. Enable Required APIs in Cloud Console
Search **APIs & Services → Library** in `https://console.cloud.google.com` and click **Enable** on:
- **Cloud Run Admin API**
- **Artifact Registry API**

### 2. Create the Artifact Registry Repository in Cloud Console
1. Search **Artifact Registry** in Cloud Console → click **+ Create Repository**.
2. Fill in:
   - **Name**: `crestview`
   - **Format**: `Docker`
   - **Location type**: `Region` → **`asia-south1 (Mumbai)`**
3. Click **Create**.

### 3. Create a Service Account & Download JSON Key in Cloud Console
1. Search **IAM & Admin → Service Accounts** → click **+ Create Service Account**.
2. **Service account name**: `crestview-deployer` → click **Create and Continue**.
3. Under **Grant this service account access to project**, add these **3 roles**:
   - **Cloud Run Admin** (`roles/run.admin`)
   - **Artifact Registry Writer** (`roles/artifactregistry.writer`)
   - **Service Account User** (`roles/iam.serviceAccountUser`)
4. Click **Done**.
5. Click on the newly created `crestview-deployer@...` service account → open the **Keys** tab → **Add Key → Create new key → JSON → Create**. A `.json` file downloads to your computer.

### 4. Add GitHub Secrets & Variables
Open your GitHub repository (`https://github.com/Uday1110/crestview-app`) → **Settings → Secrets and variables → Actions**:

#### Secrets (`New repository secret`)
| Name | Value |
| --- | --- |
| `GCP_PROJECT_ID` | Your GCP Project ID (found in the top project dropdown in Cloud Console, e.g. `crestview-desk-123456`) |
| `GCP_SA_KEY` | Open the downloaded `.json` file in Notepad, copy **all** its contents, and paste here |
| `GEMINI_API_KEY` | Your Gemini API key (or leave empty/dummy if using `demo` mode) |

*(Delete the downloaded `.json` key file from your Downloads folder afterward for security.)*

#### Optional Variables (**Variables** tab)
| Name | Default | Description |
| --- | --- | --- |
| `DPIA_STATUS` | `pending` | Set to `approved` to unblock live Gemini extraction |
| `PROVIDER_MODE` | `demo` | Set to `live` (with `DPIA_STATUS=approved`) to call Gemini |

### 5. Deploy
Push your code to `main` (or go to **Actions → Build and Deploy to Google Cloud Run → Run workflow**). Once green, expand the **Deploy to Cloud Run** step in the GitHub Actions log to copy your live `https://...run.app` URL.

> **SQLite Note**: Cloud Run containers have an ephemeral disk; `--max-instances=1` keeps one instance warm and `buildApp()` auto-seeds `data/crestview.db` on startup. For persistent edits across container restarts, attach a Cloud Storage volume in Cloud Run or migrate SQLite to Cloud SQL.
