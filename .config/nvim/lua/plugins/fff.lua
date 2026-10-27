return {
  "dmtrKovalenko/fff.nvim",
  build = function() require("fff.download").download_or_build_binary() end,
  opts = { preview = { binary_file_threshold = 0 } },
  keys = {
    { "<leader>p", function() require("fff").find_files() end, desc = "Find project files (fff)" },
    { "<leader>f", function() require("fff").live_grep() end, desc = "Grep project files (fff)" },
  },
}
