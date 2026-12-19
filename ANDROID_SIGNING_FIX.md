# Correção da Assinatura Android

## Problema

O comando `npx expo prebuild --clean` sobrescreve o `build.gradle` e usa a keystore de debug ao invés da keystore de produção, causando erro no Play Store.

## Solução Aplicada

### 1. ✅ Configuração do build.gradle corrigida

O arquivo `android/app/build.gradle` foi atualizado para usar a keystore de produção:

```gradle
signingConfigs {
    debug {
        storeFile file('debug.keystore')
        storePassword 'android'
        keyAlias 'androiddebugkey'
        keyPassword 'android'
    }
    release {
        if (project.hasProperty('MYAPP_UPLOAD_STORE_FILE')) {
            storeFile file(MYAPP_UPLOAD_STORE_FILE)
            storePassword MYAPP_UPLOAD_STORE_PASSWORD
            keyAlias MYAPP_UPLOAD_KEY_ALIAS
            keyPassword MYAPP_UPLOAD_KEY_PASSWORD
        }
    }
}
buildTypes {
    debug {
        signingConfig signingConfigs.debug
    }
    release {
        signingConfig signingConfigs.release // CORRIGIDO: antes era debug
        // ... resto das configurações
    }
}
```

### 2. ✅ Credenciais no gradle.properties

As credenciais ficam em `android/gradle.properties` (pasta ignorada pelo git). A senha não é versionada:

```properties
MYAPP_UPLOAD_STORE_FILE=../../upload-keystore.jks
MYAPP_UPLOAD_KEY_ALIAS=upload
MYAPP_UPLOAD_STORE_PASSWORD=<definida localmente; nunca versionar>
MYAPP_UPLOAD_KEY_PASSWORD=<definida localmente; nunca versionar>
```

## Como Evitar o Problema no Futuro

### Opção 1: NÃO USE `--clean` (Recomendado)

Ao invés de:

```bash
npx expo prebuild --clean
```

Use apenas:

```bash
npx expo prebuild
```

O `--clean` apaga tudo e regenera do zero. Use apenas em casos extremos.

### Opção 2: Versione a pasta android

Remova `/android` do `.gitignore` e commite as configurações:

1. Edite `.gitignore` e remova a linha `/android`
2. Commit as configurações do Android:

```bash
git add android/
git commit -m "chore: versionar configurações Android"
```

**Vantagens:**

- Configurações preservadas entre rebuilds
- Histórico de mudanças
- Menos chance de perder configurações importantes

**Desvantagens:**

- Mais arquivos no repositório
- Possíveis conflitos em merge

### Opção 3: Script de pós-prebuild

Crie um script que restaura as configurações após o prebuild:

```bash
# scripts/fix-android-signing.sh
#!/bin/bash

# Backup das configurações
if [ ! -f "android/app/build.gradle.backup" ]; then
    cp android/app/build.gradle android/app/build.gradle.backup
fi

# Restaurar após prebuild
cp android/app/build.gradle.backup android/app/build.gradle
```

## Verificação da Assinatura

Para verificar se o App Bundle está usando a keystore correta:

```bash
cd android
./gradlew bundleRelease

# Verificar impressão digital
keytool -printcert -jarfile app/build/outputs/bundle/release/app-release.aab
```

Deve mostrar:

```
SHA1: 45:0E:A7:EC:64:97:F2:50:94:2F:73:DC:D6:5B:4B:37:3D:05:80:81
```

## Build para Produção

Comando correto para gerar o App Bundle:

```bash
cd android
./gradlew bundleRelease
```

O arquivo será gerado em:

```
android/app/build/outputs/bundle/release/app-release.aab
```

## Notas Importantes

- ✅ A configuração já foi corrigida
- ✅ Próximos builds usarão a keystore correta
- ⚠️ Evite `prebuild --clean` a menos que seja absolutamente necessário
- ⚠️ Se usar `--clean`, você precisará reconfigurar o `build.gradle` manualmente

## Comandos Úteis

```bash
# Build release (recomendado)
cd android && ./gradlew bundleRelease

# Limpar build sem apagar configurações
cd android && ./gradlew clean

# Verificar keystore
keytool -list -v -keystore upload-keystore.jks -alias upload
```

## Segredos da chave de upload

- A senha do keystore (e da chave, que é a mesma) fica **somente** em `credentials.json` e `android/gradle.properties`, ambos ignorados pelo git, junto com `upload-keystore.jks`. Nunca coloque a senha em documentação ou commits.
- A senha anterior foi exposta neste arquivo no histórico do git e foi **trocada em 19/12/2026**. A chave (impressão digital SHA1 `45:0E:A7:EC:64:97:F2:50:94:2F:73:DC:D6:5B:4B:37:3D:05:80:81`) não mudou, então a Play continua aceitando as atualizações.
- Para trocar a senha de novo: faça backup do keystore fora do projeto, rode `keytool -storepasswd -keystore upload-keystore.jks -storepass:file <arquivo-com-a-senha-atual> -new:file <arquivo-com-a-nova>` (arquivos com permissão 600, para a senha não aparecer no histórico do shell), atualize `credentials.json` e `android/gradle.properties` e confirme que o SHA1 continua o mesmo.
