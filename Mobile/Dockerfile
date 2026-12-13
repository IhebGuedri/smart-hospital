# Application Android (patient) : ce n'est pas un serveur, ce conteneur COMPILE l'APK de debug.
#   docker compose --profile mobile run --rm mobile-apk   -> Mobile/dist/hospital-debug.apk
# L'application appelle ensuite http://<ip-du-pc>:8080 et :8000, publiés par docker-compose.
FROM eclipse-temurin:25-jdk

ENV ANDROID_HOME=/opt/android-sdk \
    ANDROID_SDK_ROOT=/opt/android-sdk \
    GRADLE_USER_HOME=/opt/gradle-home
ENV PATH=$PATH:$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools

# SDK Android en ligne de commande ; AGP télécharge lui-même les build-tools manquants (licences acceptées).
ARG CMDLINE_TOOLS=commandlinetools-linux-13114758_latest.zip
RUN apt-get update \
 && apt-get install -y --no-install-recommends unzip curl \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir -p $ANDROID_HOME/cmdline-tools \
 && curl -fsSL https://dl.google.com/android/repository/$CMDLINE_TOOLS -o /tmp/tools.zip \
 && unzip -q /tmp/tools.zip -d $ANDROID_HOME/cmdline-tools \
 && mv $ANDROID_HOME/cmdline-tools/cmdline-tools $ANDROID_HOME/cmdline-tools/latest \
 && rm /tmp/tools.zip \
 && yes | sdkmanager --licenses > /dev/null \
 && sdkmanager "platform-tools" "platforms;android-37.0" "build-tools;36.1.0"

WORKDIR /src
COPY . .
# Fichiers venant de Windows : fins de ligne LF et bit exécutable pour le wrapper Gradle.
RUN sed -i 's/\r$//' gradlew && chmod +x gradlew \
 && ./gradlew --no-daemon -q :app:assembleDebug

CMD ["sh", "-c", "mkdir -p /out && cp app/build/outputs/apk/debug/app-debug.apk /out/hospital-debug.apk && echo 'APK : Mobile/dist/hospital-debug.apk'"]
