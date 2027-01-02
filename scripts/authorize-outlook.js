const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

const rootPath = path.join(__dirname, '..');
const envPath = path.join(rootPath, '.env');
dotenv.config({ path: envPath });

const clientId = process.env.OUTLOOK_CLIENT_ID;
const scope = 'https://graph.microsoft.com/Mail.Send offline_access';
const deviceCodeUrl = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/devicecode';
const tokenUrl = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token';

function sleep(milliseconds) {
    return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function saveRefreshToken(token) {
    if (!fs.existsSync(envPath)) {
        throw new Error('Crie o arquivo .env na pasta do projeto antes de autorizar o Outlook.');
    }

    const contents = fs.readFileSync(envPath, 'utf8');
    const assignment = `OUTLOOK_REFRESH_TOKEN=${JSON.stringify(token)}`;
    const expression = /^OUTLOOK_REFRESH_TOKEN=.*$/m;
    const updated = expression.test(contents)
        ? contents.replace(expression, assignment)
        : `${contents}${contents && !contents.endsWith('\n') ? '\n' : ''}${assignment}\n`;
    fs.writeFileSync(envPath, updated, 'utf8');
}

async function postForm(url, values) {
    const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(values)
    });
    const result = await response.json().catch(() => ({}));
    return { response, result };
}

async function authorize() {
    if (!clientId) {
        throw new Error('Defina OUTLOOK_CLIENT_ID no .env antes de autorizar.');
    }

    const { response, result: device } = await postForm(deviceCodeUrl, {
        client_id: clientId,
        scope
    });
    if (!response.ok || !device.device_code) {
        throw new Error(device.error_description || `Não foi possível iniciar a autorização (HTTP ${response.status}).`);
    }

    console.log(device.message);
    let interval = Math.max(Number(device.interval) || 5, 1) * 1000;
    const expiresAt = Date.now() + Number(device.expires_in || 900) * 1000;

    while (Date.now() < expiresAt) {
        await sleep(interval);
        const tokenResult = await postForm(tokenUrl, {
            grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
            client_id: clientId,
            device_code: device.device_code
        });

        if (tokenResult.response.ok && tokenResult.result.refresh_token) {
            saveRefreshToken(tokenResult.result.refresh_token);
            console.log('Outlook autorizado. O token foi salvo no .env; reinicie o backend.');
            return;
        }

        const error = tokenResult.result.error;
        if (error === 'authorization_pending') continue;
        if (error === 'slow_down') {
            interval += 5000;
            continue;
        }
        throw new Error(tokenResult.result.error_description || `A autorização do Outlook falhou: ${error || `HTTP ${tokenResult.response.status}`}.`);
    }

    throw new Error('O código de autorização expirou. Execute npm run smtp:authorize novamente.');
}

authorize().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
});
