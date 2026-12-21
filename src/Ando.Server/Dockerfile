# =============================================================================
# Dockerfile for Ando.Server
#
# Multi-stage build that creates a production-ready image for the CI server.
# Includes Docker CLI for Docker-in-Docker build execution.
#
# Build: docker build -t ando-server -f src/Ando.Server/Dockerfile .
# Run: docker run -p 17100:8080 -v /var/run/docker.sock:/var/run/docker.sock ando-server
# =============================================================================

# -----------------------------------------------------------------------------
# Stage 1: Build React Frontend
# -----------------------------------------------------------------------------
FROM node:20-alpine AS frontend
WORKDIR /app

# Copy package files for better layer caching
COPY src/Ando.Server/ClientApp/package*.json ./

# Install dependencies
RUN npm ci

# Copy source code
COPY src/Ando.Server/ClientApp ./

# Build the React application
RUN npm run build

# -----------------------------------------------------------------------------
# Stage 2: Build .NET Backend
# -----------------------------------------------------------------------------
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src

# Copy project files first for better layer caching
COPY src/Ando/Ando.csproj src/Ando/
COPY src/Ando.Server/Ando.Server.csproj src/Ando.Server/

# Restore dependencies
RUN dotnet restore src/Ando.Server/Ando.Server.csproj

# Copy all source code (excluding ClientApp node_modules via .dockerignore)
COPY src/ src/

# Copy built frontend from Stage 1 into wwwroot/app
COPY --from=frontend /wwwroot/app src/Ando.Server/wwwroot/app

# Build and publish
WORKDIR /src/src/Ando.Server
RUN dotnet publish -c Release -o /app

# -----------------------------------------------------------------------------
# Stage 3: Runtime
# -----------------------------------------------------------------------------
FROM mcr.microsoft.com/dotnet/aspnet:10.0

# OCI labels to link container to GitHub repository
LABEL org.opencontainers.image.source="https://github.com/aduggleby/ando"
LABEL org.opencontainers.image.description="ANDO CI Server - A typed C# build system"
LABEL org.opencontainers.image.licenses="MIT"

# Install Docker CLI for Docker-in-Docker capability.
# The server needs to spawn Docker containers for builds.
# The repository follows the base image's distribution ($ID: the .NET 10 images are Ubuntu 24.04,
# .NET 9's were Debian), so a base change cannot point apt at the wrong distribution.
RUN apt-get update && \
    apt-get install -y --no-install-recommends \
        ca-certificates \
        curl \
        gnupg && \
    install -m 0755 -d /etc/apt/keyrings && \
    curl -fsSL https://download.docker.com/linux/$(. /etc/os-release && echo "$ID")/gpg -o /etc/apt/keyrings/docker.asc && \
    chmod a+r /etc/apt/keyrings/docker.asc && \
    echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/$(. /etc/os-release && echo "$ID") $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | \
        tee /etc/apt/sources.list.d/docker.list > /dev/null && \
    apt-get update && \
    apt-get install -y --no-install-recommends docker-ce-cli && \
    rm -rf /var/lib/apt/lists/*

# Install git for cloning repositories
RUN apt-get update && \
    apt-get install -y --no-install-recommends git && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy published application
COPY --from=build /app .

# Create directories for data volumes
RUN mkdir -p /data/artifacts /data/repos /data/keys

# Expose HTTP port
EXPOSE 8080

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
    CMD curl -f http://localhost:8080/health || exit 1

# Run the application
ENTRYPOINT ["dotnet", "Ando.Server.dll"]
