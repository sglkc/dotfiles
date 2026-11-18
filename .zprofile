# ------------------------------------------------------------------------------
# Environment variables and PATH configuration
# ------------------------------------------------------------------------------

export EDITOR="$(which nvim) --clean"

# Local bin
LOCAL_BIN="$HOME/.local/bin"
[[ -d "$LOCAL_BIN" ]] && export PATH="$LOCAL_BIN:$PATH"

# Unified package managers location
export PACKAGE_STORE="$HOME/.local/share/packages"
if [[ ! -d "$PACKAGE_STORE" ]]; then
  echo 'Creating package managers cache directory'
  mkdir -p "$PACKAGE_STORE"
fi

# proto version manager (node, go, python, uv, moon, ...)
export PROTO_HOME="$HOME/.proto"
export PNPM_HOME="$PACKAGE_STORE/pnpm"
export UV_HOME="$PACKAGE_STORE/uv"
export UV_CACHE_DIR="$UV_HOME/cache"
export UV_TOOL_BIN_DIR="$UV_HOME/bin"
export UV_TOOL_DIR="$UV_HOME/tools"
export UV_PYTHON_BIN_DIR="$UV_HOME/python/bin"
export UV_PYTHON_INSTALL_DIR="$UV_HOME/python"
export UV_PYTHON_CACHE_DIR="$UV_HOME/python/cache"
export UV_PYTHON_INSTALL_BIN=1
export GOPATH="$PACKAGE_STORE/go"

if [[ -d "$PROTO_HOME" ]]; then
  [[ -d "$PROTO_HOME/bin" ]] && export PATH="$PROTO_HOME/bin:$PATH"
  [[ -d "$PROTO_HOME/shims" ]] && export PATH="$PROTO_HOME/shims:$PATH"
  # upwards-global: project .prototools overrides, else ~/.proto/.prototools
  if (( $+commands[proto] )); then
    eval "$(proto activate zsh -c upwards-global)"
  fi
fi

# pnpm global bins live in $PNPM_HOME/bin (v11+); activate only adds $PNPM_HOME
if [[ -d "$PNPM_HOME/bin" ]]; then
  export PATH="$PATH:$PNPM_HOME/bin"
fi

# php version manager
[[ -s "${HOME}/.phpbrew/bashrc" ]] && \. "${HOME}/.phpbrew/bashrc"

if [[ -d "$PACKAGE_STORE/composer/vendor/bin" ]]; then
  export COMPOSER_HOME="$PACKAGE_STORE/composer"
  export PATH="$PATH:$COMPOSER_HOME/vendor/bin"
fi

# dotnet
DOTNET_DIR="$HOME/.dotnet/tools"
[[ -d "$DOTNET_DIR" ]] && export PATH="$PATH:$DOTNET_DIR"

# android studio from apt
export ANDROID_HOME="/usr/lib/android-sdk"
[[ -d "$ANDROID_HOME/tools/bin" ]] && export PATH="$ANDROID_HOME/tools/bin:$PATH"
[[ -d "$ANDROID_HOME/platform-tools" ]] && export PATH="$ANDROID_HOME/platform-tools:$PATH"
[[ -d "$ANDROID_HOME/tools" ]] && export PATH="$ANDROID_HOME/tools:$PATH"

# rustup for rust
[[ -d "$HOME/.cargo/bin" && -s "$HOME/.cargo/env" ]] && . "$HOME/.cargo/env"

# # fzf environment options (Uncomment when needed)
# export FZF_COMPLETION_TRIGGER="!"
# export FZF_DEFAULT_OPTS=" \
# --color=bg+:#313244,bg:#1e1e2e,spinner:#f5e0dc,hl:#f38ba8 \
# --color=fg:#cdd6f4,header:#f38ba8,info:#cba6f7,pointer:#f5e0dc \
# --color=marker:#b4befe,fg+:#cdd6f4,prompt:#cba6f7,hl+:#f38ba8 \
# --color=selected-bg:#45475a \
# --color=border:#313244,label:#cdd6f4"

# php
export PHP_HOME="$PROTO_HOME/tools/php/$PROTO_PHP_VERSION"
[[ -d "$HOME/.composer/vendor/bin" ]] && export PATH="$HOME/.composer/vendor/bin:$PATH"
