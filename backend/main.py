import os, uuid, io, zipfile, csv, secrets, hashlib, json, logging, tempfile, time
from pathlib import Path
from contextlib import asynccontextmanager
from concurrent.futures import ThreadPoolExecutor
from fastapi import (
    FastAPI,
    UploadFile,
    File,
    Form,
    Header,
    HTTPException,
    Depends,
)
from fastapi.responses import Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from fastapi.routing import APIRoute
from PIL import Image, ImageChops
from dotenv import load_dotenv
import psycopg
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool
import httpx
from security import SecurityMiddleware

# ============================================================
# CONFIGURATION
# ============================================================

BASE_DIR = Path(__file__).resolve().parent
load_dotenv(BASE_DIR / ".env")

SYMBOLS = dict(
    enumerate(
        "0 1 2 3 4 5 6 7 8 9 + − × ÷ = ≠ ≈ < > ≤ ≥ "
        "α β γ δ θ λ μ π σ ω ∫ ∂ ∇ ∑ ∏ √ ∞ ± ∈".split()
    )
)

logging.basicConfig(level=logging.INFO)

logging.getLogger("httpx").setLevel(logging.WARNING)
logging.getLogger("httpcore").setLevel(logging.WARNING)

log = logging.getLogger(__name__)

# Export configuration
EXPORT_MAX_WORKERS = 32
EXPORT_BATCH_SIZE = 128
EXPORT_MAX_ATTEMPTS = 3
EXPORT_SPOOL_SIZE = 8_000_000
EXPORT_CHUNK_SIZE = 65_536

# ============================================================
# APPLICATION LIFESPAN
# ============================================================

@asynccontextmanager
async def lifespan(app):

    required_env_vars = (
        "DATABASE_URL",
        "SUPABASE_URL",
        "SUPABASE_SERVICE_ROLE_KEY",
        "ADMIN_KEY",
    )

    for name in required_env_vars:
        if not os.getenv(name):
            raise RuntimeError(f"Missing {name}")

    if len(os.environ["ADMIN_KEY"]) < 24:
        raise RuntimeError(
            "ADMIN_KEY must have at least 24 characters"
        )

    # PostgreSQL connection pool
    app.state.pool = ConnectionPool(
        os.environ["DATABASE_URL"],
        min_size=1,
        max_size=5,
        kwargs={
            "row_factory": dict_row,
            "prepare_threshold": None,
        },
        open=False,
    )

    app.state.pool.open(wait=True)

    # Supabase Storage HTTP client
    app.state.storage = httpx.Client(
        base_url=(
            os.environ["SUPABASE_URL"].rstrip("/")
            + "/storage/v1/"
        ),
        headers={
            "Authorization": (
                "Bearer "
                + os.environ["SUPABASE_SERVICE_ROLE_KEY"]
            ),
            "apikey": os.environ["SUPABASE_SERVICE_ROLE_KEY"],
        },
        timeout=30,
    )
    try:
        yield
    finally:
        app.state.storage.close()
        app.state.pool.close()

# ============================================================
# FASTAPI APPLICATION
# ============================================================

app = FastAPI(
    lifespan=lifespan,
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)

app.add_middleware(SecurityMiddleware)

# ============================================================
# HELPER FUNCTIONS
# ============================================================

def db():
    return app.state.pool.connection()

def storage(method, path, **kwargs):
    try:
        response = app.state.storage.request(
            method,
            path,
            **kwargs,
        )
        response.raise_for_status()
        return response

    except httpx.HTTPError:
        log.exception("Storage operation failed")
        raise HTTPException(
            status_code=503,
            detail="Image storage unavailable; try again",
        )


def admin(x_admin_key: str = Header(default="")):

    valid_key = secrets.compare_digest(
        os.environ["ADMIN_KEY"].encode(),
        x_admin_key.encode(),
    )
    if not valid_key:
        raise HTTPException(
            status_code=401,
            detail="Invalid admin key",
        )

# ============================================================
# HEALTH CHECK
# ============================================================
@app.get("/health")
def health():
    with db() as conn:
        conn.execute(
            "SELECT 1 FROM public.writers LIMIT 1"
        )
    return {"ok": True}


# ============================================================
# WRITER REGISTRATION
# ============================================================
@app.post("/writers")
def writer(consent: bool = Form(...)):
    if not consent:
        raise HTTPException(
            status_code=400,
            detail="Consent required",
        )

    writer_id = uuid.uuid4().hex

    with db() as conn:
        conn.execute(
            """
            INSERT INTO public.writers (id, consent_at)
            VALUES (%s, now())
            """,
            (writer_id,),
        )
    return {"writer": writer_id}


# ============================================================
# SYMBOL TASK ASSIGNMENT
# ============================================================
@app.get("/task/{writer}")
def task(writer: str):

    with db() as conn:
        # Validate and lock the writer.
        existing_writer = conn.execute(
            """
            SELECT id
            FROM public.writers
            WHERE id = %s
            FOR UPDATE
            """,
            (writer,),
        ).fetchone()

        if not existing_writer:
            raise HTTPException(
                status_code=404,
                detail="Unknown writer",
            )

        # Retrieve class distribution.
        rows = conn.execute(
            """
            SELECT
                label,
                COUNT(*) AS n,
                COUNT(*) FILTER (
                    WHERE writer = %s
                ) AS own
            FROM public.samples
            WHERE status != 'rejected'
            GROUP BY label
            """,
            (writer,),
        ).fetchall()

        counts = {
            row["label"]: (row["own"], row["n"])
            for row in rows
        }

        # Prioritize symbols with fewer submissions
        # from this writer, followed by global class balance.
        label = min(
            SYMBOLS,
            key=lambda k: (
                *counts.get(k, (0, 0)),
                secrets.randbelow(100000),
            ),
        )

        # Remove previous tasks.
        conn.execute(
            """
            DELETE FROM public.tasks
            WHERE writer = %s
            """,
            (writer,),
        )

        # Create a new task.
        task_id = uuid.uuid4().hex

        conn.execute(
            """
            INSERT INTO public.tasks (id, writer, label)
            VALUES (%s, %s, %s)
            """,
            (task_id, writer, label),
        )
        # Retrieve the writer's contribution count.
        count = conn.execute(
            """
            SELECT COUNT(*) AS n
            FROM public.samples
            WHERE writer = %s
              AND status != 'rejected'
            """,
            (writer,),
        ).fetchone()["n"]

    return {
        "task": task_id,
        "symbol": SYMBOLS[label],
        "count": count,
    }


# ============================================================
# IMAGE SUBMISSION
# ============================================================
@app.post("/submit")
def submit(
    task_id: str = Form(...),
    writer: str = Form(...),
    method: str = Form(...),
    image: UploadFile = File(...),
):
    # --------------------------------------------------------
    # Read and validate the uploaded image.
    # --------------------------------------------------------
    raw = image.file.read(2_000_001)

    if len(raw) > 2_000_000:
        raise HTTPException(
            status_code=413,
            detail="Image too large",
        )

    try:
        im = Image.open(io.BytesIO(raw))
        if im.format != "PNG" or max(im.size) > 2048:
            raise ValueError()
        im = im.convert("L")
        white_background = Image.new(
            "L",
            im.size,
            255,
        )
        difference = ImageChops.difference(
            im,
            white_background,
        )
        drawing = difference.point(
            lambda p: 255 if p > 30 else 0
        )
        if not drawing.getbbox():
            raise ValueError()
    except Exception:
        raise HTTPException(
            status_code=400,
            detail="Invalid or blank PNG",
        )
    # --------------------------------------------------------
    # Generate the image digest and sample ID.
    # --------------------------------------------------------
    digest = hashlib.sha256(
        im.tobytes() + str(im.size).encode()
    ).hexdigest()
    sample_id = uuid.uuid4().hex
    buffer = io.BytesIO()
    im.save(
        buffer,
        format="PNG",
    )
    uploaded = False

    # --------------------------------------------------------
    # Save the sample and upload its image.
    # --------------------------------------------------------
    try:
        with db() as conn:
            conn.execute(
                """
                SELECT id
                FROM public.writers
                WHERE id = %s
                FOR UPDATE
                """,
                (writer,),
            )
            task_record = conn.execute(
                """
                SELECT *
                FROM public.tasks
                WHERE id = %s
                  AND writer = %s
                  AND NOT used
                FOR UPDATE
                """,
                (task_id, writer),
            ).fetchone()

            if not task_record:
                raise HTTPException(
                    status_code=400,
                    detail="Invalid task; load a new symbol",
                )

            # Insert the sample metadata.
            conn.execute(
                """
                INSERT INTO public.samples (
                    id,
                    writer,
                    label,
                    method,
                    digest
                )
                VALUES (%s, %s, %s, %s, %s)
                """,
                (
                    sample_id,
                    writer,
                    task_record["label"],
                    method[:20],
                    digest,
                ),
            )

            # Upload the image to Supabase Storage.
            storage(
                "POST",
                f"object/mathscript-images/{sample_id}.png",
                content=buffer.getvalue(),
                headers={
                    "Content-Type": "image/png",
                    "x-upsert": "false",
                },
            )

            uploaded = True

            # Mark the task as completed.
            conn.execute(
                """
                UPDATE public.tasks
                SET used = true
                WHERE id = %s
                """,
                (task_id,),
            )
    except psycopg.errors.UniqueViolation:
        raise HTTPException(
            status_code=409,
            detail="Duplicate drawing",
        )
    except Exception:
        # Remove the uploaded image if the database
        # operation fails after the upload.
        if uploaded:
            try:
                storage(
                    "DELETE",
                    "object/mathscript-images",
                    json={
                        "prefixes": [f"{sample_id}.png"]
                    },
                )

            except Exception:
                log.exception("Orphan cleanup failed")
        raise
    return {"id": sample_id}

# ============================================================
# ADMIN: RETRIEVE SAMPLES
# ============================================================
@app.get(
    "/admin/samples",
    dependencies=[Depends(admin)],
)
def samples(
    status: str = "pending",
    offset: int = 0,
):
    with db() as conn:
        rows = conn.execute(
            """
            SELECT *
            FROM public.samples
            WHERE status = %s
            ORDER BY created DESC, id
            LIMIT 100
            OFFSET %s
            """,
            (status, max(0, offset)),
        ).fetchall()
        return [
            dict(row) | {
                "symbol": SYMBOLS[row["label"]]
            }
            for row in rows
        ]

# ============================================================
# ADMIN: DATASET STATISTICS
# ============================================================
@app.get(
    "/admin/stats",
    dependencies=[Depends(admin)],
)
def stats():
    with db() as conn:
        rows = conn.execute(
            """
            SELECT
                label,
                status,
                COUNT(*) AS n
            FROM public.samples
            GROUP BY label, status
            """
        ).fetchall()
    statuses = [
        "pending",
        "approved",
        "rejected",
    ]

    return [
        {
            "symbol": symbol,
            "label": label,
            **{
                status: sum(
                    row["n"]
                    for row in rows
                    if row["label"] == label
                    and row["status"] == status
                )
                for status in statuses
            },
        }
        for label, symbol in SYMBOLS.items()
    ]

# ============================================================
# ADMIN: RETRIEVE IMAGE
# ============================================================
@app.get(
    "/admin/image/{sid}",
    dependencies=[Depends(admin)],
)
def img(sid: str):
    with db() as conn:
        existing_sample = conn.execute(
            """
            SELECT id
            FROM public.samples
            WHERE id = %s
            """,
            (sid,),
        ).fetchone()
        if not existing_sample:
            raise HTTPException(status_code=404)
    response = storage(
        "GET",
        f"object/authenticated/mathscript-images/{sid}.png",
    )
    return Response(
        content=response.content,
        media_type="image/png",
        headers={
            "Cache-Control": "no-store",
        },
    )

# ============================================================
# ADMIN: REVIEW SAMPLE
# ============================================================
@app.post(
    "/admin/review/{sid}",
    dependencies=[Depends(admin)],
)
def review(
    sid: str,
    status: str,
):
    if status not in ["approved", "rejected"]:
        raise HTTPException(status_code=400)

    with db() as conn:
        result = conn.execute(
            """
            UPDATE public.samples
            SET status = %s
            WHERE id = %s
            """,
            (status, sid),
        )
        if not result.rowcount:
            raise HTTPException(status_code=404)

    return {"ok": True}

# ============================================================
# ADMIN: DELETE WRITER
# ============================================================
@app.delete(
    "/admin/writer/{writer}",
    dependencies=[Depends(admin)],
)
def delete_writer(writer: str):
    # Keep database records until storage deletion succeeds,
    # allowing a failed request to be retried.
    with db() as conn:
        existing_writer = conn.execute(
            """
            SELECT id
            FROM public.writers
            WHERE id = %s
            FOR UPDATE
            """,
            (writer,),
        ).fetchone()

        if not existing_writer:
            raise HTTPException(
                status_code=404,
                detail="Unknown writer",
            )

        rows = conn.execute(
            """
            SELECT id
            FROM public.samples
            WHERE writer = %s
            """,
            (writer,),
        ).fetchall()
        image_ids = [
            f"{row['id']}.png"
            for row in rows
        ]

        # Delete images in batches of 100.
        for i in range(0, len(image_ids), 100):
            storage(
                "DELETE",
                "object/mathscript-images",
                json={
                    "prefixes": image_ids[i:i + 100]
                },
            )

        # Delete the associated database records.
        conn.execute(
            """
            DELETE FROM public.samples
            WHERE writer = %s
            """,
            (writer,),
        )
        conn.execute(
            """
            DELETE FROM public.tasks
            WHERE writer = %s
            """,
            (writer,),
        )
        conn.execute(
            """
            DELETE FROM public.writers
            WHERE id = %s
            """,
            (writer,),
        )

    return {
        "deleted": len(image_ids)
    }

# ============================================================
# EXPORT HELPER: DOWNLOAD A SINGLE IMAGE
# ============================================================
def download_export_image(row):
    sample_id = row["id"]
    label = row["label"]

    archive_path = f"images/{label}/{sample_id}.png"
    storage_path = (
        f"object/authenticated/mathscript-images/"
        f"{sample_id}.png"
    )

    # Retry only transient HTTP and network failures.
    for attempt in range(1, EXPORT_MAX_ATTEMPTS + 1):
        try:
            response = app.state.storage.get(
                storage_path
            )
            response.raise_for_status()
            return (
                row,
                archive_path,
                response.content,
            )

        except httpx.HTTPError as exc:
            if isinstance(exc, httpx.HTTPStatusError):
                status_code = exc.response.status_code
                retryable = (
                    status_code in (408, 429)
                    or 500 <= status_code < 600
                )

            else:
                retryable = isinstance(
                    exc,
                    httpx.TransportError,
                )

            if not retryable or attempt == EXPORT_MAX_ATTEMPTS:
                log.error(
                    "Export image download failed: "
                    "sample=%s, attempt=%d",
                    sample_id,
                    attempt,
                )
                raise HTTPException(
                    status_code=503,
                    detail=(
                        "Dataset export failed while "
                        "retrieving an image. Please try again."
                    ),
                ) from exc

            # Exponential backoff: 0.5s, 1s.
            delay = 0.5 * (2 ** (attempt - 1))
            log.warning(
                "Retrying export image %s "
                "(attempt %d/%d)",
                sample_id,
                attempt + 1,
                EXPORT_MAX_ATTEMPTS,
            )
            time.sleep(delay)

# ============================================================
# ADMIN: EXPORT APPROVED DATASET
# ============================================================
@app.get(
    "/admin/export",
    dependencies=[Depends(admin)],
)
def export():
    start_time = time.perf_counter()

    # Keep smaller archives in memory.
    # Larger archives automatically roll over to disk.
    out = tempfile.SpooledTemporaryFile(
        max_size=EXPORT_SPOOL_SIZE,
        mode="w+b",
    )
    metadata = io.StringIO()
    writer = csv.writer(metadata)
    writer.writerow([
        "path",
        "class_id",
        "symbol",
        "writer_id",
        "input_method",
        "created",
    ])

    try:
        # ----------------------------------------------------
        # Step 1: Retrieve approved sample metadata.
        # ----------------------------------------------------
        with db() as conn:
            rows = conn.execute(
                """
                SELECT
                    id,
                    label,
                    writer,
                    method,
                    created
                FROM public.samples
                WHERE status = 'approved'
                ORDER BY id
                """
            ).fetchall()
        total_images = len(rows)
        log.info(
            "Dataset export started: %d approved images",
            total_images,
        )
        downloaded = 0

        # ----------------------------------------------------
        # Step 2: Create the ZIP archive.
        # ----------------------------------------------------
        with zipfile.ZipFile(
            out,
            mode="w",
            compression=zipfile.ZIP_STORED,
        ) as archive:
            # Download multiple images concurrently.
            # Only the main thread writes to the ZIP archive.
            with ThreadPoolExecutor(
                max_workers=EXPORT_MAX_WORKERS,
                thread_name_prefix="dataset-export",
            ) as executor:
                # Process bounded batches to avoid loading
                # the entire dataset into memory.
                for batch_start in range(
                    0,
                    total_images,
                    EXPORT_BATCH_SIZE,
                ):
                    batch = rows[
                        batch_start:
                        batch_start + EXPORT_BATCH_SIZE
                    ]
                    results = executor.map(
                        download_export_image,
                        batch,
                    )

                    for row, path, content in results:
                        # Write the image into the archive.
                        archive.writestr(
                            path,
                            content,
                        )

                        # Add its corresponding metadata.
                        writer.writerow([
                            path,
                            row["label"],
                            SYMBOLS[row["label"]],
                            row["writer"],
                            row["method"],
                            row["created"],
                        ])

                        downloaded += 1

                        # Log progress every 100 images.
                        if (
                            downloaded % 100 == 0
                            or downloaded == total_images
                        ):
                            elapsed = (
                                time.perf_counter()
                                - start_time
                            )
                            progress = (
                                downloaded
                                / total_images
                                * 100
                            )
                            log.info(
                                "Export progress: "
                                "%d/%d images (%.1f%%) "
                                "| Elapsed: %.2fs",
                                downloaded,
                                total_images,
                                progress,
                                elapsed,
                            )

            # ------------------------------------------------
            # Step 3: Add metadata and class mapping.
            # ------------------------------------------------
            archive.writestr(
                "metadata.csv",
                metadata.getvalue(),
                compress_type=zipfile.ZIP_DEFLATED,
            )
            archive.writestr(
                "class_mapping.json",
                json.dumps(
                    SYMBOLS,
                    ensure_ascii=False,
                ),
                compress_type=zipfile.ZIP_DEFLATED,
            )

        # ----------------------------------------------------
        # Step 4: Finalize the archive.
        # ----------------------------------------------------
        archive_size = out.tell()
        out.seek(0)
        elapsed = time.perf_counter() - start_time
        log.info(
            "Dataset export completed: "
            "%d images | %.2f MB | %.2fs",
            total_images,
            archive_size / 1_000_000,
            elapsed,
        )
    except Exception:
        out.close()
        log.exception("Dataset export failed")
        raise
    finally:
        metadata.close()

    # --------------------------------------------------------
    # Step 5: Stream the completed ZIP archive.
    # --------------------------------------------------------

    def chunks():
        try:
            while chunk := out.read(EXPORT_CHUNK_SIZE):
                yield chunk
        finally:
            out.close()

    return StreamingResponse(
        chunks(),
        media_type="application/zip",
        headers={
            "Content-Disposition": (
                "attachment; "
                "filename=mathscript-dataset.zip"
            ),
            "Content-Length": str(archive_size),
            "Cache-Control": "no-store",
        },
    )


# ============================================================
# PRODUCTION API ROUTES
# ============================================================

# Production uses the same origin.
# Local Vite rewrites /api to the original routes.

for route in list(app.routes):
    if isinstance(route, APIRoute):
        app.add_api_route(
            "/api" + route.path,
            route.endpoint,
            methods=list(route.methods),
            dependencies=route.dependencies,
            include_in_schema=False,
        )


# ============================================================
# SERVE FRONTEND
# ============================================================

dist = BASE_DIR.parent / "frontend" / "dist"

if dist.is_dir():
    app.mount(
        "/",
        StaticFiles(
            directory=dist,
            html=True,
        ),
        name="frontend",
    )
