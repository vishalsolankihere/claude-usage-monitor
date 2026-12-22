# Safari setup (macOS)

Safari is supported through Apple's Safari Web Extension packaging flow.

## Requirements

- A Mac with a current version of Xcode and Safari.
- This project's `extension/` folder.
- A deployed HTTPS Vercel dashboard URL.

## Package the extension

From the project root in Terminal, run:

```bash
xcrun safari-web-extension-packager ./extension \
  --project-location ./safari-build \
  --app-name "Claude Usage Monitor" \
  --bundle-identifier "com.personal.claudeusagemonitor" \
  --swift
```

Apple may show compatibility warnings for unsupported manifest keys. Review them in the generated Xcode project. The core extension intentionally avoids Chrome-only APIs where practical and selects `browser` or `chrome` at runtime.

Open the generated Xcode project, select the macOS app target, then Build and Run. This registers the containing app and extension with Safari.

In Safari, choose **Safari → Settings → Extensions**, then enable **Claude Usage Monitor**. During local development, you may need Apple's setting that permits unsigned extensions. See Apple's current Safari Web Extension documentation for the exact setting in your macOS version.

Open the extension settings, paste your `https://<project>.vercel.app` dashboard URL and the pairing key generated on the dashboard, then save. Open `https://claude.ai/settings/usage` and allow notifications if Safari prompts.

## iPhone / iPad

Apple's packager can also generate an iOS target, but this first build is configured and documented for macOS Safari. iOS packaging, signing, distribution and testing are separate steps.

## Official Apple references

- https://developer.apple.com/documentation/safariservices/packaging-a-web-extension-for-safari
- https://developer.apple.com/documentation/safariservices/safari-web-extensions
