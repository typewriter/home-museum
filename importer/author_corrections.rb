# 名寄せの誤りを手で直す指示 (author_corrections.csv)。normalize_person.rb が
# 段階1 より前に読む。館が付けた誤った典拠ID は、どの段階のルールでも
# 「正しい手がかり」に見えるので、入口で取り除くしかない。
#
#   drop_authority が空 … その表記を誰とも統合しない (典拠IDも捨てる)
#   drop_authority あり … その典拠IDだけを捨てる (残りの手がかりでの統合は生かす)
#
# source_artist_id があればその館内IDの全表記に、無ければ name_raw の完全一致に効く。

require "csv"

module AuthorCorrections
  PATH = File.join(__dir__, "author_corrections.csv")

  module_function

  def by_source
    @by_source ||= (File.exist?(PATH) ? CSV.read(PATH, headers: true).map(&:to_h) : [])
                   .group_by { |row| row["source"] }
  end

  def matching(source, name_raw, source_artist_id)
    by_source.fetch(source, []).select { |row|
      id = row["source_artist_id"].to_s
      id.empty? ? row["name_raw"] == name_raw : id == source_artist_id.to_s
    }
  end

  # 統合から外す表記なら、その指示の行
  def isolation(source, name_raw, source_artist_id)
    matching(source, name_raw, source_artist_id).find { |row| row["drop_authority"].to_s.empty? }
  end

  def dropped_authorities(source, name_raw, source_artist_id)
    matching(source, name_raw, source_artist_id)
      .map { |row| row["drop_authority"].to_s }.reject(&:empty?)
  end
end
