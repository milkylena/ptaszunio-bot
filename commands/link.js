const fs = require('fs/promises');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const { SlashCommandBuilder, AttachmentBuilder, InteractionContextType } = require('discord.js');
const { download } = require('@distube/yt-dlp');
const { getCommandMessages, formatMessageTree } = require('../utils/commandMessages');

const MAX_DISCORD_FILE_BYTES = 24 * 1024 * 1024;
const MIN_VALID_FILE_BYTES = 1024;
const YTDLP_TIMEOUT_MS = 120000;

let ytDlpReadyPromise = null;
let ytDlpBinaryPathPromise = null;

const DEFAULTS = {
	"errors": {
		"invalidUrl": "Podaj poprawny link HTTP/HTTPS.",
		"downloadFailed": "Nie udało się pobrać filmu jako plik. Spróbuj innego linku lub krótszego materiału.\nSzczegóły: {{details}}"
	}
};

function ensureYtDlpReady() {
	if (!ytDlpReadyPromise) {
		ytDlpReadyPromise = download().catch(() => null);
	}
	return ytDlpReadyPromise;
}

function getYtDlpBinaryPath() {
	const resolved = require.resolve('@distube/yt-dlp');
	const distDir = path.dirname(resolved);
	const filename = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
	return path.join(distDir, '..', 'bin', filename);
}

function getYtDlpCandidatePaths() {
	const resolved = require.resolve('@distube/yt-dlp');
	const distDir = path.dirname(resolved);
	const binDir = path.join(distDir, '..', 'bin');
	return [
		getYtDlpBinaryPath(),
		path.join(binDir, 'yt-dlp'),
		path.join(binDir, 'yt-dlp.exe'),
	];
}

function runYtDlp(binaryPath, args, timeoutMs = YTDLP_TIMEOUT_MS) {
	return new Promise((resolve, reject) => {
		const child = spawn(binaryPath, args, {
			stdio: ['ignore', 'pipe', 'pipe'],
		});

		let stdout = '';
		let stderr = '';
		let done = false;

		const timeout = setTimeout(() => {
			if (done) return;
			done = true;
			child.kill('SIGKILL');
			reject(new Error('Przekroczono limit czasu pobierania.'));
		}, timeoutMs);

		child.stdout.on('data', (chunk) => {
			stdout += chunk.toString();
		});

		child.stderr.on('data', (chunk) => {
			stderr += chunk.toString();
		});

		child.on('error', (error) => {
			if (done) return;
			done = true;
			clearTimeout(timeout);
			reject(error);
		});

		child.on('close', (code) => {
			if (done) return;
			done = true;
			clearTimeout(timeout);

			if (code === 0) {
				resolve({ stdout, stderr });
				return;
			}

			const reason = (stderr || stdout || '').trim() || `yt-dlp zakończył się kodem ${code}`;
			reject(new Error(reason));
		});
	});
}

function runYtDlpWithPython(binaryPath, args, timeoutMs = YTDLP_TIMEOUT_MS) {
	const pythonBin = process.platform === 'win32' ? 'python' : '/usr/bin/python3';
	return runYtDlp(pythonBin, [binaryPath, ...args], timeoutMs);
}

async function resolveWorkingYtDlpBinary() {
	if (ytDlpBinaryPathPromise) return ytDlpBinaryPathPromise;

	ytDlpBinaryPathPromise = (async () => {
		const candidates = Array.from(new Set(getYtDlpCandidatePaths()));

		for (const candidate of candidates) {
			try {
				await fs.access(candidate);
				let probe = null;
				try {
					probe = await runYtDlpWithRetry(candidate, ['--version'], 2);
				} catch (error) {
					const message = String(error?.message || error);
					if (!/ETXTBSY|EBUSY|EACCES|ENOEXEC/i.test(message)) {
						throw error;
					}
					probe = await runYtDlpWithPython(candidate, ['--version'], 15000);
				}

				if (/\d{4}\.\d{2}\.\d{2}|\d+\.\d+/.test(String(probe?.stdout || '').trim())) {
					return candidate;
				}
			} catch {
			}
		}

		throw new Error('Nie znaleziono działającej binarki yt-dlp.');
	})().catch((error) => {
		ytDlpBinaryPathPromise = null;
		throw error;
	});

	return ytDlpBinaryPathPromise;
}

async function runYtDlpWithRetry(binaryPath, args, retries = 2) {
	let lastError = null;

	for (let attempt = 0; attempt <= retries; attempt += 1) {
		try {
			return await runYtDlp(binaryPath, args);
		} catch (error) {
			lastError = error;
			const message = String(error?.message || error);
			if (/ETXTBSY|EBUSY|EACCES|ENOEXEC/i.test(message)) {
				try {
					return await runYtDlpWithPython(binaryPath, args);
				} catch (pythonError) {
					lastError = pythonError;
				}
			}
			const isBusy = /ETXTBSY|EBUSY/i.test(message);
			if (!isBusy || attempt === retries) break;
		}
	}

	throw lastError || new Error('Nieznany błąd uruchomienia yt-dlp.');
}

async function getDownloadedFile(workDir) {
	const entries = await fs.readdir(workDir, { withFileTypes: true });
	const files = entries
		.filter((entry) => entry.isFile())
		.map((entry) => entry.name)
		.filter((name) => name.startsWith('media.'))
		.filter((name) => !name.endsWith('.part'))
		.filter((name) => !name.endsWith('.json'))
		.filter((name) => !name.endsWith('.webp'))
		.filter((name) => !name.endsWith('.jpg'))
		.filter((name) => !name.endsWith('.jpeg'))
		.filter((name) => !name.endsWith('.png'));

	if (!files.length) return null;

	let best = null;
	for (const fileName of files) {
		const filePath = path.join(workDir, fileName);
		const stat = await fs.stat(filePath).catch(() => null);
		if (!stat?.isFile()) continue;
		if (!best || stat.size > best.size) {
			best = { filePath, size: stat.size };
		}
	}

	return best;
}

async function cleanupMediaFiles(workDir) {
	const entries = await fs.readdir(workDir, { withFileTypes: true }).catch(() => []);
	const toRemove = entries
		.filter((entry) => entry.isFile())
		.map((entry) => entry.name)
		.filter((name) => name.startsWith('media.'));

	await Promise.all(
		toRemove.map((name) => fs.rm(path.join(workDir, name), { force: true }).catch(() => null)),
	);
}

function buildDownloadArgs(outputTemplate, mediaUrl, formatSelector) {
	return [
		'--no-playlist',
		'--no-warnings',
		'--no-progress',
		'--restrict-filenames',
		'--no-write-info-json',
		'--no-write-thumbnail',
		'--no-write-comments',
		'--socket-timeout',
		'15',
		'--max-filesize',
		'24M',
		'-f',
		formatSelector,
		'-o',
		outputTemplate,
		mediaUrl,
	];
}

module.exports = {
	data: new SlashCommandBuilder()
		.setName('link')
		.setDescription('Pobiera film z podanego linku (TikTok, YouTube, X, Reddit i inne).')
		.setContexts(InteractionContextType.Guild, InteractionContextType.PrivateChannel)
		.addStringOption((option) =>
			option
				.setName('url')
				.setDescription('Link do posta/filmu (np. TikTok, YouTube, X, Reddit).')
				.setRequired(true),
		),

	async run(interaction, bot) {
		await interaction.deferReply();
		const messages = getCommandMessages(bot || interaction.client, 'link', DEFAULTS);

		const inputUrl = interaction.options.getString('url', true).trim();
		let parsedUrl;

		try {
			parsedUrl = new URL(inputUrl);
			if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
				throw new Error('unsupported protocol');
			}
		} catch {
			await interaction.editReply(messages.errors.invalidUrl);
			return;
		}

		const workDir = path.join(os.tmpdir(), 'ptaszunio-link', interaction.id);

		try {
			await ensureYtDlpReady();
			await fs.mkdir(workDir, { recursive: true });
			const ytDlpBinaryPath = await resolveWorkingYtDlpBinary();

			const outputTemplate = path.join(workDir, 'media.%(ext)s');
			const formatAttempts = [
				'bestvideo*[height<=720]+bestaudio/best[height<=720]/best',
				'bestvideo*[vcodec!=none]+bestaudio/best[vcodec!=none]/best',
				'best[vcodec!=none][acodec!=none]/best[vcodec!=none]/best',
				'best',
			];

			let lastError = null;
			for (const formatSelector of formatAttempts) {
				await cleanupMediaFiles(workDir);
				try {
					const args = buildDownloadArgs(outputTemplate, parsedUrl.toString(), formatSelector);
					await runYtDlpWithRetry(ytDlpBinaryPath, args);
					const probe = await getDownloadedFile(workDir);
					if (probe && probe.size >= MIN_VALID_FILE_BYTES) {
						lastError = null;
						break;
					}
					lastError = new Error('Pobrany plik jest pusty lub uszkodzony (0 B).');
				} catch (attemptError) {
					lastError = attemptError;
				}
			}

			if (lastError) throw lastError;

			const downloaded = await getDownloadedFile(workDir);
			if (!downloaded) {
				throw new Error('Nie udało się znaleźć pobranego pliku wideo.');
			}

			if (downloaded.size < MIN_VALID_FILE_BYTES) {
				throw new Error('Pobrany plik jest pusty lub uszkodzony (0 B).');
			}

			if (downloaded.size > MAX_DISCORD_FILE_BYTES) {
				throw new Error('Pobrany plik przekracza limit Discorda (24 MB).');
			}

			const ext = path.extname(downloaded.filePath) || '.mp4';
			const attachment = new AttachmentBuilder(downloaded.filePath, {
				name: `link${ext}`,
			});

			await interaction.editReply({
				files: [attachment],
			});
		} catch (error) {
			await interaction.editReply(formatMessageTree(messages.errors.downloadFailed, {
				details: String(error.message || error).slice(0, 300),
			}));
		} finally {
			await fs.rm(workDir, { recursive: true, force: true }).catch(() => null);
		}
	},
};
