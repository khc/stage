# Infra

```
infra/
├── modules/
│   ├── platform/        Cloud Run jobs, agent services, extract service, the Elysia control service and Pub/Sub topics (shared by local and GCP)
│   │   ├── locals.tf            env maps, topic names, agent service URLs
│   │   ├── topics.tf            Pub/Sub topics
│   │   ├── agent-jobs.tf        Cloud Run jobs for the agents
│   │   ├── agent-services.tf    agent services and their invoker IAM
│   │   ├── extract-service.tf
│   │   ├── control-service.tf
│   │   └── variables.tf         grouped: shared, agents, agent services, extract, control service
│   └── gcp/
│       ├── foundation/  GCP project APIs, VPC/subnet with Private Google Access, Firestore, Cloud SQL (teryt), Secret Manager, service accounts, custom roles
│       ├── app/         GCP workload layer wiring modules/platform with Direct VPC egress and resource-scoped IAM
│       └── cloud-sql/   One Cloud SQL for PostgreSQL instance with its database, a loader user and a read-only user (called by foundation)
├── compose/             The local Docker Compose services (floci, mlflow, qdrant, neo4j, traefik), included by the root docker-compose.yml
└── envs/
    ├── local/           Floci (local GCP emulator): provider endpoints, plain env values; imdb.tf and teryt.tf hold the Floci Cloud SQL instances and their variables
    └── gcp/{dev,prod}/  GCP environments, each split into foundation/ and app/ roots (remote GCS backend)
```

## Where do I change X

| To change                                                         | Edit                                                                               |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Which agent apps exist locally                                    | the defaults of `agent_apps` and `agent_service_apps` in `envs/local/variables.tf` |
| An agent's environment locally                                    | `agent_app_env` in `envs/local/main.tf`                                            |
| The shape of a Cloud Run job (resources, timeout, retries)        | `modules/platform/agent-jobs.tf`                                                   |
| An agent's quick-host service                                     | `modules/platform/agent-services.tf`                                               |
| The control service or the extract service                        | `modules/platform/control-service.tf`, `modules/platform/extract-service.tf`       |
| Pub/Sub topic names                                               | `modules/platform/locals.tf`                                                       |
| A variable of the platform module                                 | `modules/platform/variables.tf` (grouped by section)                               |
| GCP IAM for the workloads                                         | `modules/gcp/app/main.tf`                                                          |
| GCP APIs, VPC, Firestore, service accounts, secrets, custom roles | `modules/gcp/foundation/main.tf`                                                   |
| Cloud SQL on GCP                                                  | `modules/gcp/cloud-sql`, called from `modules/gcp/foundation/main.tf`              |
| Cloud SQL on Floci                                                | `envs/local/imdb.tf`, `envs/local/teryt.tf`                                        |
| dev or prod values                                                | `envs/gcp/<env>/<layer>/terraform.tfvars` (see `terraform.tfvars.example`)         |

Each environment and lifecycle layer is its own Terraform root with its own state, so foundation/stateful resources (`foundation/`) are isolated from routine application deploys (`app/`), and `local`, `dev`, and `prod` never share state or collide on resource names. Tasks `tf:apply`, `tf:create-job`, `tf:update-job`, `tf:create-extract` and `tf:remove-extract` run Terraform in `envs/local`; they do not narrow by `JOBS`. See [docs/naming-rules.md](../docs/naming-rules.md) for GCP and Docker resource naming conventions.

## Floci

    docker compose up -d floci-gcp
    # task tf:apply reads GEMINI_API_KEY, AGENT_MODEL and GOOGLE_GENAI_USE_VERTEXAI from .env (yq);
    # by hand: export TF_VAR_gemini_api_key=... (and optionally TF_VAR_agent_model, TF_VAR_use_vertexai)
    # it is a plain env value in local state: use a throwaway key
    task tf:init && task tf:apply   # or: cd envs/local && terraform init && terraform apply

If the topics or jobs already exist in Floci (created by the old scripts), `task tf:import` adopts them into the state first; `apply` fails with 409 otherwise.

The `stage--imdb--db-lcl` Cloud SQL instance (PostgreSQL 17, `envs/local/imdb.tf`) is a Postgres container that Floci runs; it has no host port, and other containers on the compose network reach it as `floci-gcp-cloudsql-floci-local-stage--imdb--db-lcl:5432`. `task tf:apply` creates the instance and two users, `imdb` (loads the data) and `imdb_reader` (read-only, used by the knowledge agent). Terraform does not create the database: `bun scripts/imdb-load.ts` creates it (owned by `imdb`) and applies `data/schemas/*.sql`, including the grants of `imdb_reader` (`--no-data` runs only those database steps). `imdb_db_password` and `imdb_reader_password` are throwaway local defaults.

`stage--teryt--db-lcl` (`envs/local/teryt.tf`) is built the same way, with the users `teryt` and `teryt_reader` and the throwaway defaults `teryt_db_password` and `teryt_reader_password`. Terraform creates no database there either: `bun scripts/teryt-load.ts` creates it, applies `data/schemas/teryt*.sql` and loads the TERYT full files that `bun scripts/teryt-download.ts` saved in `.cache/teryt` (`task load-teryt` runs both). The knowledge job reaches it through `TERYT_DATABASE_URL` (`teryt_db_host`, `teryt_reader_password`). The data comes from GUS (https://eteryt.stat.gov.pl); name the source and the date of the data when you reuse it.

Floci's Cloud Run emulation rejects secret references (`valueSource`), so the jobs get the key as a plain env value; see [docs/floci-gcp.md](../docs/floci-gcp.md).

`envs/local/terraform.tfvars` is committed and must never hold secrets.

## GCP (`dev` / `prod`)

Each GCP environment has two roots under `envs/gcp/<env>/`:

1. **`foundation/`** — enables GCP APIs, creates the VPC and Private Google Access subnet for Cloud Run Direct VPC egress, creates Firestore (`prevent_destroy = true`), creates the `stage--teryt--db-<env>` Cloud SQL instance (`modules/gcp/cloud-sql`: PostgreSQL 17, `ENTERPRISE` edition, TLS only, public IPv4; backups and the tier are variables, and `deletion_protection` is on), creates `stage--gemini-api-key--sec-<env>` in Secret Manager (no secret value in Terraform state), and provisions all service accounts and permanent custom IAM roles.
2. **`app/`** — reads `foundation` outputs via `terraform_remote_state`, deploys `modules/platform` (with Direct VPC egress `ALL_TRAFFIC` on `service` so it can call internal-only `extract`), and binds topic/job/service-scoped IAM.

The Cloud SQL passwords (`teryt_db_password`, `teryt_reader_password`) are sensitive variables with no default and are not in `terraform.tfvars`: export `TF_VAR_teryt_db_password` and `TF_VAR_teryt_reader_password` before `terraform apply`. They end up in the Terraform state, so keep the state bucket private. Loading the data into dev and prd is not automated: `scripts/teryt-load.ts` runs `psql` inside the Floci container.

Bootstrap an environment (`env=dev` or `env=prd`) without `-target`:

    # 1. Foundation layer
    cd envs/gcp/dev/foundation
    cp backend.hcl.example backend.hcl         # set GCS state bucket & prefix
    cp terraform.tfvars.example terraform.tfvars
    terraform init -backend-config=backend.hcl
    terraform apply

    # 2. Populate Secret Manager once (out of Terraform state)
    printf %s "$GEMINI_API_KEY" | gcloud secrets versions add stage--gemini-api-key--sec-dev --data-file=-

    # 3. Application layer
    cd ../app
    cp backend.hcl.example backend.hcl         # set GCS state bucket & prefix
    cp terraform.tfvars.example terraform.tfvars
    terraform init -backend-config=backend.hcl
    terraform apply

Terraform ignores the image of every Cloud Run job and service after the first create, so `terraform apply` changes the infrastructure and never rolls an image back. Deploy images separately, per environment, with the `deploy` output of the Terraform root:

    task deploy-image -- dev 1.0.0              # a tag, or sha256:<digest>; `lcl` targets Floci, `dev` and `prd` GCP
    task deploy-image -- dev 1.0.0 <target>...  # only these targets (names from the `deploy` output)
    task deploy-image -- --check dev 1.0.0      # changes nothing; exits 1 for each target not running that image
    task deploy-image -- dev sha256:<digest> <target>...  # a digest names one image: give the targets that run it

It reads each job and service, swaps the first container's image and updates it, through the `@google-cloud/run` v2 clients (Floci at `CLOUD_RUN_EMULATOR_HOST`, default `localhost:4588`). A template that did not change gets no new revision, so in Floci a rebuilt `:latest` still needs `task deploy`. `image_tag` in `terraform.tfvars` only seeds the first create. The script applies the rule of `image_tag` to every deploy: a tag or a full `sha256:` digest, and not `latest` outside `lcl`. A run continues past a failed target, lists the failures and exits 1.

`terraform plan` no longer shows an image changed outside Terraform, so run `--check` (for example in CI) to compare the running images with the expected tag or digest.

The deploying identity (Application Default Credentials) needs `roles/run.developer` (`run.jobs.update`, `run.services.update`), `roles/iam.serviceAccountUser` on each runtime service account, and read access to the Terraform state bucket for `terraform output`. Terraform does not define this identity yet.

State files are gitignored, and GCP roots use `backend "gcs" {}` with restricted bucket IAM. Both `extract` and `service` reject `allUsers`/`allAuthenticatedUsers` in Terraform validation; `extract` defaults to `INGRESS_TRAFFIC_INTERNAL_ONLY` and is reached by `service` over Direct VPC egress.

Only `terraform fmt` / `terraform validate` have run against the GCP modules: nothing has been planned or applied to a live GCP project yet, and the Pub/Sub, Scheduler, and IAM condition expressions have not been verified against a project.

Floci's Firestore needs no resource (documents only). Images are built by `task build:agents`, `task build:extract-service` and `task build:control-service`.
