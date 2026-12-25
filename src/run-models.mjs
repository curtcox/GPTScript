/* The list of models that a run can use. */

const option = (value, text) => Object.assign(document.createElement('option'), { value, textContent: text });

/** Lists the connected models that can answer a run, keeping the choice if it is still there. */
export async function refreshModelSelect(select, ai) {
  const models = await ai?.models({ capability: 'generate' }).catch(() => []) ?? [];
  const usable = models.filter(({ ref }) => !ref.startsWith('paste:'));
  const chosen = select.value;
  select.replaceChildren(...usable.map(({ ref, name, destination }) => option(ref, name ? `${name} (${destination})` : ref)));
  if (!usable.length) select.append(option('', 'No model connected (Paste / Local tools)'));
  else if (usable.some(({ ref }) => ref === chosen)) select.value = chosen;
}
