# Backend Spring Boot (API hôpital, port 8080)
# Étape 1 : compilation du jar avec Maven (tests ignorés : ils demandent une base PostgreSQL).
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /src
COPY pom.xml .
RUN mvn -B -q dependency:go-offline
COPY src ./src
RUN mvn -B -q package -DskipTests && cp target/*.jar /app.jar

# Étape 2 : image d'exécution légère (JRE seulement).
FROM eclipse-temurin:21-jre
WORKDIR /app
RUN useradd --system --uid 1001 spring
COPY --from=build /app.jar app.jar
USER spring
EXPOSE 8080
# La base, la clé interne et l'URL du robot sont fournies par docker-compose (variables SPRING_DATASOURCE_*, etc.).
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75", "-jar", "/app/app.jar"]
