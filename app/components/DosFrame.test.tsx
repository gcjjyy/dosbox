import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DosFrame } from "./DosFrame";

describe("DosFrame audio unlock overlay", () => {
  it("renders the touch-bypass marker around the unlock button and descendants", () => {
    const html = renderToStaticMarkup(
      <DosFrame
        loadSave={async () => null}
        driveUrl="/api/dos/fs"
        configUrl="/dosbox.conf"
        onReady={() => undefined}
        canvasOverlay={(
          <button type="button">
            <span>탭하여 음소거 해제</span>
          </button>
        )}
      />,
    );

    expect(html).toMatch(
      /<div data-dos-audio-unlock="" class="audio-unlock"[^>]*><button type="button"><span>탭하여 음소거 해제<\/span><\/button>/,
    );
  });
});
