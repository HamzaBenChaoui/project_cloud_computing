import os
from pathlib import Path
import boto3
from botocore.exceptions import ClientError
from flask import current_app

class Storage:
    def save(self, file, filename, room_id):
        raise NotImplementedError

    def get_url(self, doc_id, filename, room_id):
        raise NotImplementedError

class LocalStorage(Storage):
    def save(self, file, filename, room_id):
        project_root = Path(current_app.root_path).parent
        upload_root_cfg = Path(current_app.config.get("UPLOAD_FOLDER", "uploads"))
        upload_root_base = upload_root_cfg if upload_root_cfg.is_absolute() else (project_root / upload_root_cfg)
        upload_root = upload_root_base / str(room_id)
        upload_root.mkdir(parents=True, exist_ok=True)

        stored_path = upload_root / filename
        # Basic collision avoidance
        if stored_path.exists():
            stem = Path(filename).stem
            suffix = Path(filename).suffix
            i = 2
            while True:
                candidate = upload_root / f"{stem}-{i}{suffix}"
                if not candidate.exists():
                    stored_path = candidate
                    filename = candidate.name
                    break
                i += 1

        file.save(stored_path)
        return filename, f"{room_id}/{filename}"

    def get_path(self, stored_path_rel):
        project_root = Path(current_app.root_path).parent
        upload_root_cfg = Path(current_app.config.get("UPLOAD_FOLDER", "uploads"))
        upload_root = upload_root_cfg if upload_root_cfg.is_absolute() else (project_root / upload_root_cfg)
        return upload_root / stored_path_rel

class S3Storage(Storage):
    def __init__(self):
        self.bucket = os.getenv("S3_BUCKET")
        self.s3 = boto3.client(
            's3',
            aws_access_key_id=os.getenv("AWS_ACCESS_KEY_ID"),
            aws_secret_access_key=os.getenv("AWS_SECRET_ACCESS_KEY"),
            region_name=os.getenv("AWS_REGION", "eu-west-3")
        )

    def save(self, file, filename, room_id):
        s3_path = f"rooms/{room_id}/{filename}"
        try:
            self.s3.upload_fileobj(file, self.bucket, s3_path)
        except ClientError as e:
            raise RuntimeError(f"S3 upload failed: {e}")
        return filename, s3_path

    def get_presigned_url(self, stored_path):
        try:
            url = self.s3.generate_presigned_url(
                'get_object',
                Params={'Bucket': self.bucket, 'Key': stored_path},
                ExpiresIn=3600
            )
            return url
        except ClientError:
            return None

def get_storage():
    if os.getenv("STORAGE_TYPE") == "s3":
        return S3Storage()
    return LocalStorage()
