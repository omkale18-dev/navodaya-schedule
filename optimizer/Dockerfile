FROM python:3.11-slim
WORKDIR /app
COPY optimizer/requirements.txt /app/requirements.txt
RUN python -m pip install --no-cache-dir -r /app/requirements.txt
COPY optimizer /app/optimizer
USER 65534:65534
EXPOSE 8080
CMD ["python", "-m", "optimizer.service"]
