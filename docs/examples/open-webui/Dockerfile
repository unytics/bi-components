# The tool server (server.py), and the recorded model (fake_model.py). Built from docs/examples, for ../data:
#   docker build -f open-webui/Dockerfile docs/examples
FROM python:3.12-slim
WORKDIR /app
COPY open-webui/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY data/orders.csv data/measures.json /app/data/
COPY open-webui/server.py open-webui/dashboard.html open-webui/fake_model.py open-webui/recorded_conversation.json /app/
ENV DATA=/app/data
EXPOSE 8765
CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8765"]
