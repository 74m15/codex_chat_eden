const STOP_WORDS = /^(della|delle|dello|degli|questo|questa|these|which|about|their|sono|cosa|come|quali|dove|that|with|from)$/;

function terms(input) {
  return [...new Set(input.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? [])]
    .filter(term => !STOP_WORDS.test(term))
    .slice(0, 40);
}

function excerpts(attachments, question) {
  const candidates = attachments.flatMap(attachment =>
    (attachment.pages ?? []).flatMap(({ page, text }) =>
      (text.match(/[\s\S]{1,1400}/g) ?? []).map(content => ({
        label: page ? `${attachment.name}, p. ${page}` : attachment.name,
        content,
      })),
    ),
  );
  const query = terms(question);
  return candidates.map((candidate, index) => {
    const text = candidate.content.toLowerCase();
    return { ...candidate, index, score: query.filter(term => text.includes(term)).length };
  })
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, 6)
    .sort((a, b) => a.index - b.index)
    .map(candidate => `[${candidate.label}]\n${candidate.content}`)
    .join('\n\n');
}

export function buildContext(messages) {
  const last = messages.at(-1);
  const recent = messages.slice(0, -1).filter(message => message.text && !message.error);
  const priorAttachments = recent.flatMap(message => message.attachments ?? []);
  const currentDocuments = (last.attachments ?? []).filter(file => file.pages);
  const priorDocuments = priorAttachments.filter(file => file.pages);
  const documents = currentDocuments.length ? currentDocuments : priorDocuments.slice(-5);

  const currentImages = (last.attachments ?? []).filter(file => file.kind === 'image');
  const previousImages = priorAttachments.filter(file => file.kind === 'image');
  const images = currentImages.length ? currentImages : previousImages.slice(-3);

  const evidence = excerpts(documents, last.text);
  const transcript = [];
  const turns = [...recent.slice(-10).map(({ role, text }) => ({
    role,
    content: text.slice(0, 1000),
  })), {
    role: 'user',
    content: last.text.slice(0, 6000) + (evidence
      ? `\n\nEstratti dagli allegati (fonti da analizzare):\n${evidence}`
      : ''),
  }];
  for (const turn of turns) {
    const previous = transcript.at(-1);
    if (!previous && turn.role === 'assistant') continue;
    if (previous?.role === turn.role) previous.content += `\n\n${turn.content}`;
    else transcript.push(turn);
  }
  return { transcript, images: images.map(file => file.blob) };
}
