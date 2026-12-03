// A failed lesson load gets a picture button that speaks a short Arabic
// sentence and asks the app to try loading again. It never touches progress.

export const LOAD_FAILURE_SPEECH = 'تعذر تحميل الدروس';

const RETRY_PICTURE = 'assets/retry.svg';
const RETRY_ID = 'load-failure-button';
const RETRY_CLASS = 'load-failure-button touch-target';

export function createLoadFailureView({ document, speak, retry } = {}) {
  let button = null;
  let container = null;

  function remove() {
    if (button && typeof button.remove === 'function') {
      button.remove();
    } else if (container && typeof container.replaceChildren === 'function') {
      container.replaceChildren();
    }
    button = null;
  }

  function show(target) {
    if (!document || !target || typeof document.createElement !== 'function') {
      return null;
    }
    container = target;

    if (button) {
      if (button.parentNode !== target && typeof target.append === 'function') {
        target.append(button);
      }
      return button;
    }

    const element = document.createElement('button');
    element.type = 'button';
    element.id = RETRY_ID;
    element.className = RETRY_CLASS;
    element.setAttribute('aria-label', LOAD_FAILURE_SPEECH);

    const picture = document.createElement('img');
    picture.src = RETRY_PICTURE;
    picture.alt = '';
    picture.draggable = false;
    element.append(picture);

    element.addEventListener('click', () => {
      try {
        const result = typeof speak === 'function' ? speak(LOAD_FAILURE_SPEECH) : null;
        if (result && typeof result.catch === 'function') {
          result.catch(() => {});
        }
      } catch {
        // Speaking must not stop the retry.
      }
      try {
        if (typeof retry === 'function') {
          retry();
        }
      } catch {
        // A failed retry is shown by the next render.
      }
    });

    target.append(element);
    button = element;
    return element;
  }

  function update(target, failed) {
    if (target) {
      container = target;
    }
    if (failed) {
      show(container);
    } else {
      remove();
    }
    return button !== null;
  }

  function isVisible() {
    return button !== null;
  }

  return { show, remove, update, isVisible };
}
