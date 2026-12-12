#!/usr/bin/env ruby

# 作者名の日本語訳CSV (artist_names_ja_<source>.csv) を分割して埋めるためのバッチツール。
# サブエージェントへの指示は artist_name_prompt.md、設計判断は docs/spec_schema.md §3 と
# docs/spec_normalization.md の「作者名の日本語訳」。
#
#   ruby with_llms/artist_name_batch.rb status      進捗
#   ruby with_llms/artist_name_batch.rb next [N]    未訳の表記を持つ人物を N 人ぶん .artist_name_batch.json へ
#   ruby with_llms/artist_name_batch.rb append F    翻訳結果JSONを CSV へ追記
#
# LLM には名寄せ済みの人物 (person_key) 単位で表記ゆれをまとめて渡し、訳は生表記
# (source, name_raw) 単位で返させる。CSV に person_key は残さない。
#
# 翻訳結果JSONの形式 (id は batch.json の names[].id をそのまま写す):
#   [{"id": "met:3fa9c2d1e0", "name_ja": "...", "confidence": "high|medium|low"}, ...]
#
# 進捗の唯一の状態は CSV そのもの ((source, name_raw) の有無) なので、中断しても再開できる。
# DB への適用は ruby apply_translations.rb artists。

require "csv"
require "digest"
require "json"
require "set"
require "time"
require_relative "../db"
require_relative "../loaders"

BATCH_FILE = File.join(__dir__, ".artist_name_batch.json")
HEADER = %w[source name_raw name_ja confidence translated_at].freeze
CONFIDENCES = %w[high medium low].freeze
DEFAULT_SIZE = 30
# viewer_v2 が作者を公開する作品数の下限 (serve -artist-min-works の既定値)。
# status で「画面に出る作者がどこまで訳されたか」を見るためだけに使う。
PUBLIC_MIN = 20
MAX_WORKS = 6

def csv_path(source) = File.join(__dir__, "artist_names_ja_#{source}.csv")

# 名前をそのまま書き写させると、アクセントやカンマ入りの表記を LLM が崩して
# 突き合わせられなくなる。内容から決まる短い ID を渡す。batch.json の連番にしないのは、
# next を回し直した後に古い結果を append しても別の表記に訳が付かないようにするため。
def name_id(source, name_raw) = "#{source}:#{Digest::SHA1.hexdigest("#{source}\0#{name_raw}")[0, 10]}"

Name = Struct.new(:id, :source, :raw, :entries)
Person = Struct.new(:key, :display, :birth, :death, :images, :names)

# 対象は名寄せ済みの作者エントリ全部。プレースホルダー ("Unknown" 等) は
# person_key が NULL なので自然に外れる。館の原語表記 (seed) で全エントリが埋まって
# いる表記は訳さない (LLM 訳で上書きしないため。spec_normalization.md)。
def load_people(db)
  people = {}
  db.execute(<<~SQL).each { |key, display, birth, death, images| people[key] = Person.new(key, display, birth, death, images, []) }
    select person_key, display_name, birth_year, death_year, image_count from artists
  SQL

  db.execute(<<~SQL).each { |key, source, raw, entries|
    select a.person_key, i.source, a.name_raw, count(*)
      from image_artists a
      join images i on i.id = a.image_id
      left join image_artist_names n
             on n.image_artist_id = a.id and n.lang = 'ja' and n.method = 'source'
     where a.person_key is not null
     group by 1, 2, 3
    having sum(n.image_artist_id is null) > 0
  SQL
    person = people[key] or next
    person.names << Name.new(name_id(source, raw), source, raw, entries)
  }
  people.values.reject { |p| p.names.empty? }
end

# 訳済みの (source, name_raw) → name_ja
def load_done
  done = {}
  Loaders::SOURCES.each_key { |source|
    path = csv_path(source)
    next if !File.exist?(path)
    CSV.foreach(path, headers: true) { |row| done[[source, row["name_raw"]]] = row["name_ja"] }
  }
  done
end

def pending(person, done) = person.names.reject { |n| done.key?([n.source, n.raw]) }

# 判断材料。漢字圏の人名はローマ字表記が衝突するので (Kano Masanobu = 狩野正信 /
# 狩野雅信)、生没年と作品の文脈が要る。作品は館ごとに偏らないよう館あたり2件まで。
# Paris Musées は画像ごとに行があり同じ作品が並ぶので、タイトルで束ねてから選ぶ。
def details(db, person, done)
  # 訳として入れていない Wikidata の日本語ラベルも根拠として渡す (apply_translations.rb の
  # SEED_EXCLUDED_SOURCES)。誤りも混ざるので、どこの表記かを添えて LLM に重みを判断させる。
  originals = db.execute(<<~SQL, [person.key]).map { |source, name| { source: source, name: name } }
    select i.source, a.name_original_language, count(*)
      from image_artists a join images i on i.id = a.image_id
     where a.person_key = ? and a.name_original_language is not null
     group by 1, 2 order by 3 desc
     limit 5
  SQL

  roles = Hash.new { |h, k| h[k] = Set.new }
  db.execute(<<~SQL, [person.key]).each { |source, raw, role| roles[[source, raw]] << role }
    select distinct i.source, a.name_raw, coalesce(a.role_raw, a.role_bucket)
      from image_artists a join images i on i.id = a.image_id
     where a.person_key = ? and coalesce(a.role_raw, a.role_bucket) is not null
  SQL

  works = db.execute(<<~SQL, [person.key, MAX_WORKS]).map { |source, title, date, origin, category|
    select source, title, date, origin, category from (
      select i.source, i.title, min(i.date) as date, min(i.origin) as origin,
             min(i.category) as category,
             row_number() over (partition by i.source order by min(i.id)) as rk
        from image_artists a join images i on i.id = a.image_id
       where a.person_key = ? and coalesce(i.title, '') <> ''
       group by i.source, i.title)
     where rk <= 2
     limit ?
  SQL
    { source: source, title: title, date: date, origin: origin, category: category }.compact
  }

  translated = person.names.filter_map { |n|
    ja = done[[n.source, n.raw]]
    { source: n.source, name_raw: n.raw, name_ja: ja } if ja
  }

  {
    person_key: person.key, display_name: person.display,
    birth_year: person.birth, death_year: person.death, image_count: person.images,
    original_language_names: originals, works: works, translated: translated,
    names: pending(person, done).sort_by { |n| -n.entries }.map { |n|
      { id: n.id, source: n.source, name_raw: n.raw, entries: n.entries,
        roles: roles[[n.source, n.raw]].first(3) }
    }
  }
end

def report(people, done)
  todo = people.reject { |p| pending(p, done).empty? }
  names = people.sum { |p| p.names.size }
  left = todo.sum { |p| pending(p, done).size }
  public_todo = todo.count { |p| p.images >= PUBLIC_MIN }
  "persons=#{people.size} 未訳の表記を持つ人物=#{todo.size} " \
    "(作品#{PUBLIC_MIN}点以上=#{public_todo}) names=#{names} done=#{names - left} remaining=#{left}"
end

# ---------------------------------------------------------------- コマンド

command, argument = ARGV
# 読むだけなので DB.open (WAL への切り替えとスキーマ適用を伴う) は使わない
db = SQLite3::Database.new(DB::PATH, readonly: true)

case command
when "status"
  puts report(load_people(db), load_done)

when "next"
  size = (argument || DEFAULT_SIZE).to_i
  people = load_people(db)
  done = load_done
  # 作品点数の降順。点数が極端に偏っているので、上位から訳せば少ない回数で
  # 画面に出る作者が埋まる (名寄せの段階7 と同じ理由)。
  picked = people.reject { |p| pending(p, done).empty? }
                 .sort_by { |p| [-p.images, p.key] }.first(size)

  File.write(BATCH_FILE, JSON.pretty_generate(picked.map { |p| details(db, p, done) }))
  puts "batch=#{picked.size}人 (#{picked.sum { |p| pending(p, done).size }}表記) -> #{BATCH_FILE}"
  puts report(people, done)

when "append"
  abort "使い方: ruby with_llms/artist_name_batch.rb append <翻訳結果.json>" if argument.nil?
  abort "ファイルが無い: #{argument}" if !File.exist?(argument)

  results = JSON.parse(File.read(argument))
  abort "配列ではない: #{argument}" if !results.is_a?(Array)

  people = load_people(db)
  done = load_done
  by_id = people.flat_map(&:names).to_h { |n| [n.id, n] }
  now = Time.now.iso8601

  rows = Hash.new { |h, k| h[k] = [] }
  seen = Set.new
  results.each { |result|
    id = result["id"].to_s
    name = by_id[id] or abort "知らない id: #{id}"
    abort "同じ id が2回ある: #{id}" if !seen.add?(id)
    abort "訳済みの表記: #{id} (#{name.raw})" if done.key?([name.source, name.raw])
    abort "name_ja が空: #{id} (#{name.raw})" if result["name_ja"].to_s.strip.empty?
    abort "不正な confidence: #{result["confidence"]} (#{id})" if !CONFIDENCES.include?(result["confidence"])

    rows[name.source] << [Loaders.label(name.source), name.raw, result["name_ja"].strip,
                          result["confidence"], now]
  }

  # 抜けがあっても追記はする (次の next で同じ人物がまた出てくるだけ)。
  if File.exist?(BATCH_FILE)
    expected = JSON.parse(File.read(BATCH_FILE)).flat_map { |p| p["names"].map { |n| n["id"] } }
    missing = expected.reject { |id| seen.include?(id) }
    STDERR.puts "警告: batch.json の表記のうち #{missing.size}件が結果に無い" if missing.any?
  end

  rows.each { |source, lines|
    path = csv_path(source)
    exists = File.exist?(path)
    CSV.open(path, "a") { |csv|
      csv << HEADER if !exists
      lines.each { |line| csv << line; done[[source, line[1]]] = line[2] }
    }
  }
  puts "appended=#{seen.size}件 (#{rows.map { |s, l| "#{s}=#{l.size}" }.join(' ')})"
  puts report(people, done)

else
  abort <<~USAGE
    使い方:
      ruby with_llms/artist_name_batch.rb status
      ruby with_llms/artist_name_batch.rb next [人数]
      ruby with_llms/artist_name_batch.rb append <翻訳結果.json>
  USAGE
end

db.close
