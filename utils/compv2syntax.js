const { TextDisplayBuilder, SectionBuilder, MediaGalleryBuilder, SeparatorBuilder, ThumbnailBuilder, ButtonBuilder, ActionRowBuilder, MediaGalleryItemBuilder, ContainerBuilder } = require('@discordjs/builders');

class ButtonStyle {
    static Primary = 1;
    static Secondary = 2;
    static Success = 3;
    static Danger = 4;
    static Link = 5;
}

class CompV2SyntaxError extends Error {
    constructor(message, line = NaN) {
        super(`Linia ${line}: ${message}`);
        this.line = line;
        this.rawMessage = message;
    }
}

function createCompV2OnSyntax(rawtext, replacementData) {
    const customdata = [];
    let type = null,
        containerInd = -1,
        containerSavename = null,
        isinsection = false,
        data = undefined;

    function rtwdr(text, loc) {
        if (!replacementData || !Array.isArray(replacementData) || replacementData.length === 0) {
            return text;
        }
        const _rd = replacementData.filter((x) => {
            if (!x.in) x.in = ['buttonLabels', 'mediaDescriptions', 'textDisplays'];
            if (typeof x.in === 'string') return x.in === loc;
            if (Array.isArray(x.in) && x.in.length > 0) return x.in.includes(loc);
            return false;
        });
        if (_rd.length === 0) return text;
        const replacementFunc = typeof String.prototype.replaceAll === 'function' ? 'replaceAll' : 'replace';
        for (const item of _rd) {
            text = text[replacementFunc](item.from, item.to);
        }
        return text;
    }

    const elementsAnalyzer = {
        toSyntax(line, lineref) {
            if (line.includes('\n')) line.split('\n').at(0);
            line = line.trim().replace(/,\s+/g, ',');

            if (/^::[a-z]+<.*>$/.test(line)) line = line.slice(line.split('<').at(0).length + 1, -1);
            else if (/^::[a-z]+<.*> \[$/.test(line)) line = line.slice(line.split('<').at(0).length + 1, -3);
            else if (line.startsWith(':<') && line.endsWith('>')) line = line.slice(2, -1);
            else throw new CompV2SyntaxError(`Błąd parsera! Oczekiwano odpowiednego stylu, otrzymano ${line}`, lineref);

            line = line
                .replace(/([^\\](?:\\\\)*|^|\s+),\s*/g, (match, group1) => {
                    if (/^\s*$/.test(group1) || group1 === '') {
                        return '\u0000';
                    } else {
                        return group1 + '\u0000';
                    }
                })
                .split('\u0000')
                .filter(Boolean)
                .join(',');

            let depth = 1,
                syntax = [''],
                isNewSyntx = true;

            for (let n = 0; n < line.length; n++) {
                if (/^::[a-z]+</.test(line.substring(n)) && isNewSyntx) {
                    syntax[syntax.length - 1] += line.substring(n).split('<').at(0) + '<';
                    n += line.substring(n).split('<').at(0).length;
                    depth++;
                    isNewSyntx = true;
                    continue;
                }
                if (line.substring(n, n + 2) === ':<' && isNewSyntx) {
                    syntax[syntax.length - 1] += ':<';
                    n += 1;
                    depth++;
                    isNewSyntx = true;
                    continue;
                }
                if (line[n] === '>' && (line[n - 1] !== '\\' || line.substring(n - 2, n) === '\\\\') && (line[n + 1] == ',' || n == line.length - 1) && depth > 1) {
                    syntax[syntax.length - 1] += '>';
                    depth--;
                    continue;
                }
                if (line.substring(n, n + 2) === '\\\\') {
                    syntax[syntax.length - 1] += '\\';
                    n += 1;
                    isNewSyntx = false;
                    continue;
                }
                if (line.substring(n, n + 2) === '\\,') {
                    syntax[syntax.length - 1] += ',';
                    n += 1;
                    isNewSyntx = false;
                    continue;
                }

                if (line[n] === ',' && (line[n - 1] !== '\\' || line.substring(n - 2, n) === '\\\\') && depth == 1) {
                    syntax.push('');
                    isNewSyntx = true;
                } else if (line[n] !== ' ' || !isNewSyntx) {
                    syntax[syntax.length - 1] += line[n];
                    isNewSyntx = false;
                }
            }

            if (depth > 1) throw new CompV2SyntaxError(`Błąd parsera! Nie dokończono elementu nawiasem domykającym (">").`, lineref);

            return syntax;
        },
        functions: {
            empty(lineref, ...syntx) {
                if (syntx.filter(Boolean).length) throw new CompV2SyntaxError(`Nieprawidłowa składnia dla funkcji w przycisku. Oczekiwano 0 argumentów, otrzymano ${syntx.length}.`, lineref);
                return [];
            },
            ClassicRoles(lineref, ...syntx) {
                if (syntx.length < 1 || syntx.length > 6) throw new CompV2SyntaxError(`Nieprawidłowa składnia dla funkcji w przycisku. Oczekiwano 2-6 argumentów, otrzymano ${syntx.length}.`, lineref);

                for (const arg of syntx) {
                    if (!/^[0-9]{17,19}/.test(arg)) throw new CompV2SyntaxError(`Nieprawidłowa składnia dla funkcji w przycisku. Oczekiwano ID, otrzymano ${arg}.`, lineref);
                }

                return syntx;
            },
            ResolverRoles(lineref, ...syntx) {
                if (syntx.length < 2 || syntx.length > 6) throw new CompV2SyntaxError(`Nieprawidłowa składnia dla funkcji w przycisku. Oczekiwano 2-6 argumentów, otrzymano ${syntx.length}.`, lineref);

                let group = [];
                let char = null,
                    charcount = 0;
                for (const arg of syntx) {
                    if (!/^[+-]?[0-9]{17,19}/.test(arg)) throw new CompV2SyntaxError(`Nieprawidłowa składnia dla funkcji w przycisku. Oczekiwano ID, "+<ID>" lub "-<ID>", otrzymano ${arg}.`, lineref);

                    if (char === null) {
                        if (/^[+-]/.test(arg)) {
                            char = arg[0];
                            charcount++;
                        }
                    } else if (!/^[1-9]/.test(arg) && !arg.startsWith(char)) {
                        throw new CompV2SyntaxError(`Nieprawidłowa składnia dla funkcji w przycisku. Zadeklarowano znak "${char}", więc oczekiwano tego znaku. Otrzymano "${arg[0]}".`, lineref);
                    } else if (arg.startsWith(char)) charcount++;

                    group.push(arg);
                }

                if (charcount < 1 || charcount > 3) throw new CompV2SyntaxError(`Nieprawidłowa składnia dla funkcji w przycisku. Oczekiwano 1-3 argumentów ze znakiem "+" lub "-", otrzymano ${charcount}.`, lineref);

                group = group.map((x) => (/^[+-]/.test(x) ? x : { '+': '-', '-': '+' }[char] + x));
                return group;
            },
            TicketCreation(lineref, ...syntx) {
                if (syntx.length !== 1) {
                    throw new CompV2SyntaxError(`Nieprawidłowa składnia dla funkcji w przycisku. Oczekiwano 1 argumentu, otrzymano ${syntx.length}.`, lineref);
                }
                if (syntx[0].replace(/[a-z1-9.\-_]/g, '').length) {
                    throw new CompV2SyntaxError(`Nieprawidłowa składnia dla funkcji w przycisku. Oczekiwano ID ticketu z małymi literami, cyframi, kropką, podłogą i myślnikiem, otrzymano "${syntx[0]}".`, lineref);
                }
                if (syntx[0].length < 5 || syntx[0].length > 20) {
                    throw new CompV2SyntaxError(`Nieprawidłowa składnia dla funkcji w przycisku. Oczekiwano ID ticketu o długości 5-20 znaków, otrzymano ${syntx[0].length}.`, lineref);
                }
                return syntx;
            },
        },
        MediaShow(lineref, type, ...syntx) {
            if (type === 'thumbnail') {
                if (syntx.length < 1 || syntx.length > 3) {
                    throw new CompV2SyntaxError(`Nieprawidłowa składnia w miniaturce. Oczekiwano 1-3 argumentów, otrzymano ${syntx.length}.`, lineref);
                }
                if (!/^https?:\/\/(www\.)?[a-zA-Z0-9\-._~:/?#@!$&'()*+,;=%]+$/.test(rtwdr(syntx[0], 'url'))) {
                    throw new CompV2SyntaxError(`Nieprawidłowy URL miniaturki. Otrzymano "${syntx[0]}".`, lineref);
                }
                const item = new ThumbnailBuilder().setURL(rtwdr(syntx[0], 'url'));
                if (syntx[1]) item.setDescription(rtwdr(syntx[1], 'mediaDescriptions'));
                if (syntx[2]) {
                    if (syntx[2].toLowerCase() === 'true' || syntx[2].toLowerCase() === '1') item.setSpoiler(true);
                    else if (syntx[2].toLowerCase() === 'false' || syntx[2].toLowerCase() === '0') item.setSpoiler(false);
                    else throw new CompV2SyntaxError(`Nieprawidłowa składnia dla trzeciego argumentu miniaturki. Oczekiwano "true" lub "false", otrzymano "${syntx[2]}".`, lineref);
                }
                return item;
            } else if (type === 'gallery') {
                if (syntx.length < 1 || syntx.length > 3) {
                    throw new CompV2SyntaxError(`Nieprawidłowa składnia w galerii. Oczekiwano 1-3 argumentów, otrzymano ${syntx.length}.`, lineref);
                }
                if (!/^https?:\/\/(www\.)?[a-zA-Z0-9\-._~:/?#@!$&'()*+,;=%]+$/.test(rtwdr(syntx[0], 'url'))) {
                    throw new CompV2SyntaxError(`Nieprawidłowy URL obrazu w galerii. Otrzymano "${syntx[0]}".`, lineref);
                }
                const item = new MediaGalleryItemBuilder().setURL(rtwdr(syntx[0], 'url'));
                if (syntx[1]) item.setDescription(rtwdr(syntx[1], 'mediaDescriptions'));
                if (syntx[2]) {
                    if (syntx[2].toLowerCase() === 'true' || syntx[2].toLowerCase() === '1') item.setSpoiler(true);
                    else if (syntx[2].toLowerCase() === 'false' || syntx[2].toLowerCase() === '0') item.setSpoiler(false);
                    else throw new CompV2SyntaxError(`Nieprawidłowa składnia dla trzeciego argumentu galerii. Oczekiwano "true" lub "false", otrzymano "${syntx[2]}".`, lineref);
                }
                return item;
            } else {
                throw new CompV2SyntaxError(`Nieznany typ MediaShow: ${type}`, lineref);
            }
        },
        Button(lineref, ...syntx) {
            const item = new ButtonBuilder();
            if (syntx.length < 2 || syntx.length > 4) {
                throw new CompV2SyntaxError(`Nieprawidłowa składnia dla przycisku. Oczekiwano 2-4 argumentów, otrzymano ${syntx.length}.`, lineref);
            }

            syntx[0] = syntx[0].replace(/\\,/g, ',');

            const funcdata = {
                addrole: {
                    savename: 'ar',
                    func: this.functions.ClassicRoles,
                },
                removerole: {
                    savename: 'rr',
                    func: this.functions.ClassicRoles,
                },
                switchrole: {
                    savename: 'sr',
                    func: this.functions.ClassicRoles,
                },
                togglerole: {
                    savename: 'tr',
                    func: this.functions.ClassicRoles,
                },
                resolveroles: {
                    savename: 'er',
                    func: this.functions.ResolverRoles,
                },
                createticket: {
                    savename: 'ct',
                    func: this.functions.TicketCreation,
                },
                closeticket: {
                    savename: 'clt',
                    func: this.functions.empty,
                },
            };
            const btnfuncregex = new RegExp(`^::(${Object.keys(funcdata).join('|')})<`);

            if (/^https?:\/\/(www\.)?[a-zA-Z0-9\-._~:/?#@!$&'()*+,;=%]+$/.test(rtwdr(syntx[0], 'url'))) {
                if (syntx.length > 3) {
                    throw new CompV2SyntaxError(`Nieprawidłowa składnia dla przycisku. Podano URL, więc oczekiwano max 3 argumentów - otrzymano ${syntx.length}.`, lineref);
                }
                item.setStyle(ButtonStyle.Link).setURL(rtwdr(syntx[0], 'url'));
                var label = syntx[1],
                    emoji = syntx[2];
            } else if (btnfuncregex.test(syntx[0])) {
                const type = syntx[0].match(btnfuncregex)[1];
                const syntax = elementsAnalyzer.toSyntax(syntx[0], lineref);
                const style =
                    [
                        ['primary', 'blue', 'niebieski', '1'],
                        ['secondary', 'gray', 'grey', 'szary', '2'],
                        ['success', 'green', 'zielony', '3'],
                        ['danger', 'red', 'czerwony', '4'],
                    ].findIndex((s) => s.includes(syntx[1].toLowerCase())) + 1 || ButtonStyle.Secondary;
                item.setStyle(style).setCustomId(`cv2f\u0000${funcdata[type].savename}\u0000${funcdata[type].func(lineref, ...syntax).join('\u0000')}`);
                var label = syntx[2],
                    emoji = syntx[3];
            } else {
                throw new CompV2SyntaxError(`Nieprawidłowy przycisk. Oczekiwano URL lub poprawnej funkcji, otrzymano "${syntx[0]}".`, lineref);
            }

            if ((!emoji || emoji === '{{empty}}') && (!label || label === '{{empty}}')) {
                throw new CompV2SyntaxError(`Przycisk nie może być pusty.`, lineref);
            }
            if (label && label !== '{{empty}}') {
                item.setLabel(rtwdr(label, 'buttonLabels'));
            }
            if (emoji && emoji !== '{{empty}}') {
                const data = emoji.match(/^<(a?):([a-zA-Z0-9_]{2,32}):([0-9]{17,19})>$/);
                if (data) {
                    item.setEmoji({ animated: data[1] === 'a', name: data[2], id: data[3] });
                } else {
                    item.setEmoji({ name: emoji.trim() });
                }
            }
            return item;
        },
        Separator(lineref, ...syntx) {
            const item = new SeparatorBuilder();
            if (syntx.length > 2) {
                throw new CompV2SyntaxError(`Nieprawidłowa składnia dla "::separator<>". Oczekiwano maksymalnie 2 argumentów, otrzymano ${syntx.length}.`, lineref);
            }
            if (syntx[0]) {
                if (syntx[0].toLowerCase() === 'true' || syntx[0].toLowerCase() === '1') item.setDivider(true);
                else if (syntx[0].toLowerCase() === 'false' || syntx[0].toLowerCase() === '0') item.setDivider(false);
                else throw new CompV2SyntaxError(`Nieprawidłowa składnia dla pierwszego argumentu w "::separator<>". Oczekiwano "true" lub "false", otrzymano "${syntx[0]}".`, lineref);
            }
            if (syntx[1]) {
                if (syntx[1].toLowerCase() === 'small') item.setSpacing(1);
                else if (syntx[1].toLowerCase() === 'large') item.setSpacing(2);
                else throw new CompV2SyntaxError(`Nieprawidłowa składnia dla drugiego argumentu w "::separator<>". Oczekiwano "small" lub "large", otrzymano "${syntx[1]}".`, lineref);
            }
            return item;
        },
        Container(lineref, ...syntx) {
            const item = new ContainerBuilder();
            if (syntx.length > 2) {
                throw new CompV2SyntaxError(`Nieprawidłowa składnia dla "::separator<>". Oczekiwano maksymalnie 2 argumentów, otrzymano ${syntx.length}.`, lineref);
            }
            if (syntx[0]) {
                if (/^(1677721[0-5]|1677720[0-9]|16777[0-1][0-9]{2}|1677[0-6][0-9]{3}|167[0-6][0-9]{4}|16[0-6][0-9]{5}|1[0-5][0-9]{6}|[1-9][0-9]{6}|0)$/.test(syntx[0])) item.setAccentColor(parseInt(syntx[0]));
                if (/^#[0-9a-f]{3}$/i.test(syntx[0])) item.setAccentColor(parseInt(`${syntx[0][1].toLowerCase().repeat(2)}${syntx[0][2].toLowerCase().repeat(2)}${syntx[0][3].toLowerCase().repeat(2)}`, 16));
                else if (/^#[0-9a-f]{6}$/i.test(syntx[0])) item.setAccentColor(parseInt(syntx[0].toLowerCase().substring(1, 7), 16));
                else if (syntx[0].startsWith('::rgb<') && syntx[0].endsWith('>')) {
                    const syntax = elementsAnalyzer
                        .toSyntax(syntx[0], lineref)
                        .map(parseInt)
                        .filter((x) => !isNaN(x) && x >= 0 && x <= 255);
                    if (syntax.length !== 3) throw new CompV2SyntaxError(`Nieprawidłowa składnia dla "::rgb<>". Oczekiwano 3 poprawnych argumentów (liczba od 0 do 255), otrzymano ${syntax.length}.`, lineref);
                    item.setAccentColor(syntax);
                } else if (syntx[0].startsWith('::hsl<') && syntx[0].endsWith('>')) {
                    const syntax = elementsAnalyzer.toSyntax(syntx[0], lineref).filter((x) => /^[0-9]+%?$/.test(x));
                    if (syntax.length !== 3) throw new CompV2SyntaxError(`Nieprawidłowa składnia dla "::hsl<>". Oczekiwano 3 poprawnych argumentów (liczba lub procent), otrzymano ${syntax.length}.`, lineref);
                    const H = parseInt(syntax[0]);
                    if (H < 0 || H > 360) throw new CompV2SyntaxError(`Nieprawidłowa składnia dla "::hsl<>". Oczekiwano liczby od 0 do 360, otrzymano ${H}.`, lineref);
                    const [, S, L] = syntax.map((x) => (x.endsWith('$') ? parseInt(x) / 100 : parseFloat(x.replace(',', '.'))));
                    if (S < 0 || S > 100) throw new CompV2SyntaxError(`Nieprawidłowa składnia dla "::hsl<>". Oczekiwano liczby od 0 do 100%, otrzymano ${S * 100}%.`, lineref);
                    if (L < 0 || L > 100) throw new CompV2SyntaxError(`Nieprawidłowa składnia dla "::hsl<>". Oczekiwano liczby od 0 do 100%, otrzymano ${L * 100}%.`, lineref);

                    const c = (1 - Math.abs(2 * L - 1)) * S;
                    const x = c * (1 - Math.abs(((H / 60) % 2) - 1));
                    const m = L - c / 2;
                    let [r, g, b] = [0, 0, 0];
                    if (H < 60) [r, g, b] = [c, x, 0];
                    else if (H < 120) [r, g, b] = [x, c, 0];
                    else if (H < 180) [r, g, b] = [0, c, x];
                    else if (H < 240) [r, g, b] = [0, x, c];
                    else if (H < 300) [r, g, b] = [x, 0, c];
                    else [r, g, b] = [c, 0, x];
                    r = Math.round((r + m) * 255);
                    g = Math.round((g + m) * 255);
                    b = Math.round((b + m) * 255);
                    item.setAccentColor([r, g, b]);
                } else {
                    throw new CompV2SyntaxError(`Nieprawidłowa składnia dla pierwszego argumentu w "::container<>". Oczekiwano liczby (0-16777215), kodu HEX (#000000-#FFFFFF), "::rgb<>" lub "::hsl<>". Otrzymano "${syntx[0]}".`, lineref);
                }
            }
            if (syntx[1]) {
                if (syntx[1].toLowerCase() === 'true' || syntx[0].toLowerCase() === '1') item.setSpoiler(true);
                else if (syntx[1].toLowerCase() === 'false' || syntx[0].toLowerCase() === '0') item.setSpoiler(false);
                else throw new CompV2SyntaxError(`Nieprawidłowa składnia dla pierwszego argumentu w "::separator<>". Oczekiwano "true" lub "false", otrzymano "${syntx[0]}".`, lineref);
            }

            return item;
        },
    };

    const lines = rawtext.split(/\n/g);
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (line && !type) {
            if (line === ']' && containerInd > -1 && !isinsection) {
                const elements = customdata.splice(containerInd);
                const container = customdata[containerInd - 1];
                if (!(container instanceof ContainerBuilder)) {
                    throw new Error(`Błąd parsera! Oczekiwano ContainerBuildera na indeksie ${containerInd - 1}, otrzymano ${container.constructor.name}`);
                }
                elements.forEach((el) => {
                    if (el instanceof ActionRowBuilder) container.addActionRowComponents(el);
                    else if (el instanceof TextDisplayBuilder) container.addTextDisplayComponents(el);
                    else if (el instanceof SectionBuilder) container.addSectionComponents(el);
                    else if (el instanceof MediaGalleryBuilder) container.addMediaGalleryComponents(el);
                    else if (el instanceof SeparatorBuilder) container.addSeparatorComponents(el);
                    else throw new Error(`Błąd parsera! Nieznany element: ${el.constructor.name}`);
                });
                customdata[containerInd - 1] = container;
                type = 'container';
                containerSavename = null;
                containerInd = -1;
                continue;
            }
            switch (true) {
                case (line.startsWith('::embed<') || line.startsWith('::container<')) && line.endsWith('> ['): {
                    if (containerInd == -1) {
                        if (line.startsWith('::embed<')) containerSavename = 'embed';
                        else containerSavename = 'container';
                        containerInd = customdata.push(elementsAnalyzer.Container(i + 1, ...elementsAnalyzer.toSyntax(line, i + 1)));
                        break;
                    } else {
                        type = 'text';
                        data = rtwdr(line, 'textDisplays').trim();
                        break;
                    }
                }
                case line.startsWith('::section<') && line.endsWith('> ['): {
                    type = 'section';
                    isinsection = true;
                    let syntx = elementsAnalyzer.toSyntax(line, i + 1),
                        accessory = null;
                    if (syntx.length !== 1) throw new CompV2SyntaxError(`Nieprawidłowa składnia dla \"::section<>\". Oczekiwanego 1 argumentu, otrzymano ${syntx.length}`);
                    if (syntx.at(0).startsWith('::thumbnail<') && syntx.at(0).endsWith('>')) accessory = 'thumbnail';
                    else if (syntx.at(0).startsWith('::button<') && syntx.at(0).endsWith('>')) accessory = 'button';
                    else throw new CompV2SyntaxError(`Nieprawidłowa składnia dla "::section<>". Oczekiwano "::thumbnail<>" lub "::button<>", otrzymano "${syntx.at(0).substring(0, 10)}".`, i + 1);
                    data = {
                        accessory: accessory == 'button' ? elementsAnalyzer.Button(i + 1, ...elementsAnalyzer.toSyntax(syntx.at(0), i + 1)) : elementsAnalyzer.MediaShow(i + 1, 'thumbnail', ...elementsAnalyzer.toSyntax(syntx.at(0), i + 1)),
                        content: [''],
                    };

                    break;
                }
                case line.startsWith('::separator<') && line.endsWith('>'): {
                    let syntx = elementsAnalyzer.toSyntax(line, i + 1);
                    customdata.push(elementsAnalyzer.Separator(i + 1, ...syntx));
                    type = null;
                    data = undefined;
                    break;
                }
                case line.startsWith('::actionrow<') && line.endsWith('>'): {
                    let syntx = elementsAnalyzer.toSyntax(line, i + 1);
                    if (syntx.length > 5 || syntx.length < 1) throw new CompV2SyntaxError(`Nieprawidłowa składnia dla "::actionrow<>". Oczekiwano 1-5 argumentów, otrzymano ${syntx.length}.`, i + 1);
                    customdata.push(
                        new ActionRowBuilder().addComponents(
                            ...syntx.map((x) => {
                                if (x.startsWith('::button<') && x.endsWith('>')) return elementsAnalyzer.Button(i + 1, ...elementsAnalyzer.toSyntax(x, i + 1));
                                console.log(x);
                                throw new CompV2SyntaxError(`Nieprawidłowa składnia dla "::actionrow<>". Oczekiwano "::button<>", otrzymano "${x.substring(0, 10)}".`, i + 1);
                            })
                        )
                    );
                    type = null;
                    data = undefined;
                    break;
                }
                case line.startsWith('::gallery<') && line.endsWith('>'): {
                    let syntx = elementsAnalyzer.toSyntax(line, i + 1);
                    if (syntx.length > 10 || syntx.length < 1) throw new CompV2SyntaxError(`Nieprawidłowa składnia dla "::gallery<>. Oczekiwano 1-10 argumentów, otrzymano ${syntx.length}.`, i + 1);
                    customdata.push(
                        new MediaGalleryBuilder().addItems(
                            ...syntx.map((x) => {
                                if (x.startsWith(':<') && x.endsWith('>')) return elementsAnalyzer.MediaShow(i + 1, 'gallery', ...elementsAnalyzer.toSyntax(x, i + 1));
                                throw new CompV2SyntaxError(`Nieprawidłowa składnia dla "::actionrow<>". Oczekiwano ":<>", otrzymano "${syntx.at(0).substring(0, 3)}".`, i + 1);
                            })
                        )
                    );
                    type = null;
                    data = undefined;
                    break;
                }
                default:
                    type = 'text';
                    data = rtwdr(line, 'textDisplays').trim();
                    break;
            }
        } else if (line && type) {
            if (
                type === 'text' &&
                (line === ']' || /^(::(?:embed|container|section|separator|actionrow|gallery)<)/.test(line))
            ) {
                customdata.push(new TextDisplayBuilder().setContent(data));
                data = undefined;
                type = null;
                i--;
                continue;
            }
            if (type === 'section') {
                if (line === ']' && isinsection) {
                    data.content[data.content.length - 1] = new TextDisplayBuilder().setContent(data.content[data.content.length - 1]);
                    const sec = new SectionBuilder().addTextDisplayComponents(...data.content);
                    if (data.accessory instanceof ThumbnailBuilder) {
                        sec.setThumbnailAccessory(data.accessory);
                    } else if (data.accessory instanceof ButtonBuilder) {
                        sec.setButtonAccessory(data.accessory);
                    }
                    customdata.push(sec);
                    isinsection = false;
                    type = null;
                    data = undefined;
                } else if (isinsection) {
                    data.content[data.content.length - 1] += (data.content[data.content.length - 1] ? '\n' : '') + rtwdr(line, 'textDisplays').trim();
                } else if (containerInd == -1) {
                    throw new CompV2SyntaxError(`Oczekiwano zakończenia w "::section<>", znaleziono jednak znaki po nawiasie zamykającym ("]")`);
                } else {
                    if (type === 'text') {
                        customdata.push(new TextDisplayBuilder().setContent(data));
                    }
                    const elements = customdata.splice(containerInd);
                    const container = customdata[containerInd - 1];
                    if (!(container instanceof ContainerBuilder)) {
                        throw new Error(`Błąd parsera! Oczekiwano ContainerBuildera na indeksie ${containerInd - 1}, otrzymano ${container.constructor.name}`);
                    }
                    elements.forEach((el) => {
                        if (el instanceof ActionRowBuilder) container.addActionRowComponents(el);
                        else if (el instanceof TextDisplayBuilder) container.addTextDisplayComponents(el);
                        else if (el instanceof SectionBuilder) container.addSectionComponents(el);
                        else if (el instanceof MediaGalleryBuilder) container.addMediaGalleryComponents(el);
                        else if (el instanceof SeparatorBuilder) container.addSeparatorComponents(el);
                        else throw new Error(`Błąd parsera! Nieznany element: ${el.constructor.name}`);
                    });
                    customdata[containerInd - 1] = container;
                    type = 'container';
                    containerSavename = null;
                    containerInd = -1;
                }
            } else if (containerInd > -1 && !isinsection && line === ']') {
                if (type === 'text') {
                    customdata.push(new TextDisplayBuilder().setContent(data));
                }
                const elements = customdata.splice(containerInd);
                const container = customdata[containerInd - 1];
                if (!(container instanceof ContainerBuilder)) {
                    throw new Error(`Błąd parsera! Oczekiwano ContainerBuildera na indeksie ${containerInd - 1}, otrzymano ${container.constructor.name}`);
                }
                elements.forEach((el) => {
                    if (el instanceof ActionRowBuilder) container.addActionRowComponents(el);
                    else if (el instanceof TextDisplayBuilder) container.addTextDisplayComponents(el);
                    else if (el instanceof SectionBuilder) container.addSectionComponents(el);
                    else if (el instanceof MediaGalleryBuilder) container.addMediaGalleryComponents(el);
                    else if (el instanceof SeparatorBuilder) container.addSeparatorComponents(el);
                    else throw new Error(`Błąd parsera! Nieznany element: ${el.constructor.name}`);
                });
                customdata[containerInd - 1] = container;
                type = 'container';
                containerSavename = null;
                containerInd = -1;
            } else if (type === 'container') {
                throw new CompV2SyntaxError(`Oczekiwano zakończenia w "::${containerSavename}<>", znaleziono jednak znaki po nawiasie zamykającym ("]")`, i + 1);
            } else if (type === 'gallery' || type === 'separator' || type === 'actionrow') {
                throw new CompV2SyntaxError(`"::gallery<>", "::separator<>" oraz "::actionrow<>" nie mogą być wieloliniowe.`, i + 1);
            } else if (type === 'text') {
                data += '\n' + rtwdr(line, 'textDisplays').trim();
            }
        } else if (!line && type) {
            if (isinsection) {
                data.content[data.content.length - 1] = new TextDisplayBuilder().setContent(data.content[data.content.length - 1]);
                data.content[data.content.length] = '';
            } else {
                if (type === 'text') {
                    customdata.push(new TextDisplayBuilder().setContent(data));
                }
                data = undefined;
                type = null;
            }
        }
    }
    if (isinsection) throw new CompV2SyntaxError(`Nieprawidłowa składnia! Nie zamknięto sekcji.`, lines.length);
    if (containerInd > -1) throw new CompV2SyntaxError(`Nieprawidłowa składnia! Nie zamknięto kontenera.`, lines.length);
    if (type === 'text') {
        customdata.push(new TextDisplayBuilder().setContent(data));
    }
    return customdata;
}

function createCompV2FromBlocks(accentHex, blocks, replacementData = []) {
    const hex = String(accentHex || '#6c53ff').replace(/^#/, '').padEnd(6, '0').slice(0, 6);
    const accentColor = parseInt(hex, 16) || 0x6c53ff;

    function rtwdr(text, loc) {
        if (!replacementData || !replacementData.length) return String(text || '');
        let result = String(text || '');
        for (const item of replacementData) {
            let locations = item.in;
            if (!locations) locations = ['buttonLabels', 'mediaDescriptions', 'textDisplays'];
            if (typeof locations === 'string') locations = [locations];
            if (!locations.includes(loc)) continue;
            result = result.replace(item.from, item.to);
        }
        return result;
    }

    function parseEmoji(emojiStr) {
        if (!emojiStr) return null;
        const s = String(emojiStr).trim();
        const m = s.match(/^<(a?):([a-zA-Z0-9_]{2,32}):(\d{17,19})>$/);
        if (m) return { animated: m[1] === 'a', name: m[2], id: m[3] };
        if (s) return { name: s };
        return null;
    }

    const container = new ContainerBuilder().setAccentColor(accentColor);

    for (const block of blocks || []) {
        if (!block || !block.type) continue;

        if (block.type === 'text') {
            const content = rtwdr(block.content, 'textDisplays').trim();
            if (content) container.addTextDisplayComponents(new TextDisplayBuilder().setContent(content));

        } else if (block.type === 'separator') {
            const sep = new SeparatorBuilder();
            sep.setDivider(block.divider !== false);
            sep.setSpacing(block.spacing === 'large' ? 2 : 1);
            container.addSeparatorComponents(sep);

        } else if (block.type === 'section') {
            const section = new SectionBuilder();
            const text = rtwdr(block.content, 'textDisplays').trim();
            if (text) section.addTextDisplayComponents(new TextDisplayBuilder().setContent(text));

            if (block.accessoryType === 'thumbnail' && block.thumbnail?.url) {
                const url = rtwdr(block.thumbnail.url, 'url');
                const thumb = new ThumbnailBuilder().setURL(url);
                const desc = rtwdr(block.thumbnail.description || '', 'mediaDescriptions');
                if (desc) thumb.setDescription(desc);
                if (block.thumbnail.spoiler) thumb.setSpoiler(true);
                section.setThumbnailAccessory(thumb);
            } else if (block.accessoryType === 'button' && block.button?.url && block.button?.label) {
                const url = rtwdr(block.button.url, 'url');
                const label = rtwdr(block.button.label, 'buttonLabels');
                const btn = new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(url).setLabel(label);
                const emoji = parseEmoji(block.button.emoji);
                if (emoji) btn.setEmoji(emoji);
                section.setButtonAccessory(btn);
            }
            container.addSectionComponents(section);

        } else if (block.type === 'row') {
            const buttons = (block.buttons || []).slice(0, 5).map((btn) => {
                if (!btn?.label || !btn?.url) return null;
                const url = rtwdr(btn.url, 'url');
                const label = rtwdr(btn.label, 'buttonLabels');
                const b = new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(url).setLabel(label);
                const emoji = parseEmoji(btn.emoji);
                if (emoji) b.setEmoji(emoji);
                return b;
            }).filter(Boolean);
            if (buttons.length) container.addActionRowComponents(new ActionRowBuilder().addComponents(...buttons));

        } else if (block.type === 'gallery') {
            const items = (block.items || []).slice(0, 10).map((it) => {
                const url = rtwdr(it?.url || '', 'url');
                if (!url) return null;
                const item = new MediaGalleryItemBuilder().setURL(url);
                const desc = rtwdr(it?.description || '', 'mediaDescriptions');
                if (desc) item.setDescription(desc);
                if (it?.spoiler) item.setSpoiler(true);
                return item;
            }).filter(Boolean);
            if (items.length) container.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(...items));
        }
    }

    return [container];
}

function applyReplacementsToRawComponents(components, replacementData) {
    if (!replacementData || !replacementData.length) return components;

    function replaceIn(str, loc) {
        let result = String(str || '');
        for (const item of replacementData) {
            let locations = item.in;
            if (!locations) locations = ['buttonLabels', 'mediaDescriptions', 'textDisplays'];
            if (typeof locations === 'string') locations = [locations];
            if (locations.includes(loc)) result = result.replace(item.from, item.to);
        }
        return result;
    }

    function traverse(node) {
        if (Array.isArray(node)) return node.map(traverse);
        if (!node || typeof node !== 'object') return node;
        const out = {};
        for (const [k, v] of Object.entries(node)) {
            if (k === 'content' && typeof v === 'string') out[k] = replaceIn(v, 'textDisplays');
            else if (k === 'description' && typeof v === 'string') out[k] = replaceIn(v, 'mediaDescriptions');
            else if (k === 'url' && typeof v === 'string') out[k] = replaceIn(v, 'url');
            else if (k === 'label' && typeof v === 'string') out[k] = replaceIn(v, 'buttonLabels');
            else out[k] = typeof v === 'object' ? traverse(v) : v;
        }
        return out;
    }

    return traverse(components);
}

function buildCompV2Components(storedValue, replacementData = []) {
    if (!storedValue) return null;
    const str = String(storedValue).trim();

    if (str.startsWith('[')) {
        try {
            const parsed = JSON.parse(str);
            if (Array.isArray(parsed)) {
                return applyReplacementsToRawComponents(parsed, replacementData);
            }
        } catch {
        }
    }

    if (str.startsWith('{')) {
        try {
            const parsed = JSON.parse(str);
            if (parsed && Array.isArray(parsed.blocks)) {
                return createCompV2FromBlocks(parsed.accentColor, parsed.blocks, replacementData);
            }
        } catch {
        }
    }

    return createCompV2OnSyntax(str, replacementData);
}

module.exports = {
    createCompV2OnSyntax,
    createCompV2FromBlocks,
    buildCompV2Components,
    CompV2SyntaxError,
};
