import { useEffect, useState } from "react"
import type { ReactNode } from "react"
import { Link, useParams } from "react-router-dom"
import { ArrowLeft, CalendarDays, Clock3, Eye, Tag, UserRound } from "lucide-react"
import { useAuth } from "../contexts/AuthContext"
import { PublicSiteFooter, PublicSiteHeader } from "./PublicSiteChrome"
import SiteLoader from "./SiteLoader"
import "./BlogPages.css"

interface BlogPostData {
  _id: string
  title: string
  slug: string
  author?: string
  category?: string
  excerpt?: string
  content: string
  publishDate?: string
  views?: number
  readTime?: number
}

function formatDate(value?: string) {
  const date = value ? new Date(value) : null
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })
    : "Recently"
}

function formatContent(content: string) {
  const elements: ReactNode[] = []
  let listItems: string[] = []

  const flushList = () => {
    if (!listItems.length) return
    elements.push(
      <ul key={`list-${elements.length}`}>
        {listItems.map((item, index) => <li key={index}>{item}</li>)}
      </ul>,
    )
    listItems = []
  }

  content.split(/\r?\n/).forEach((line) => {
    if (line.startsWith("- ")) {
      listItems.push(line.slice(2))
      return
    }

    flushList()
    if (!line.trim()) return

    if (line.startsWith("### ")) {
      elements.push(<h3 key={elements.length}>{line.slice(4)}</h3>)
    } else if (line.startsWith("## ")) {
      elements.push(<h2 key={elements.length}>{line.slice(3)}</h2>)
    } else if (line.startsWith("# ")) {
      elements.push(<h1 key={elements.length}>{line.slice(2)}</h1>)
    } else if (line.startsWith("**") && line.endsWith("**")) {
      elements.push(<p key={elements.length}><strong>{line.slice(2, -2)}</strong></p>)
    } else {
      elements.push(<p key={elements.length}>{line}</p>)
    }
  })

  flushList()
  return elements
}

export default function BlogPost() {
  const { slug } = useParams<{ slug: string }>()
  const [post, setPost] = useState<BlogPostData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const { axiosInstance } = useAuth()

  useEffect(() => {
    if (!slug) {
      setError("This field note could not be found.")
      setLoading(false)
      return
    }

    let active = true
    setLoading(true)
    setError(null)
    axiosInstance
      .get(`/api/blog/slug/${encodeURIComponent(slug)}`)
      .then((response) => {
        if (!active) return
        if (response.data.success && response.data.data) setPost(response.data.data)
        else setError("This field note could not be found.")
      })
      .catch((requestError) => {
        console.error("Failed to load blog post:", requestError)
        if (active) {
          setError(
            requestError.response?.status === 404
              ? "This field note could not be found."
              : "We couldn't load this field note. Please try again in a moment.",
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [slug, axiosInstance])

  return (
    <div className="site-page public-blog-page">
      <PublicSiteHeader />
      <main>
        {loading ? (
          <SiteLoader message="Loading field note..." caption="Opening this field note for you." />
        ) : error || !post ? (
          <section className="blog-article-wrap">
            <div className="site-container">
              <div className="blog-empty-state" role="status">
                <div>
                  <h2>Field note unavailable</h2>
                  <p>{error || "This field note could not be found."}</p>
                  <Link to="/blog" className="blog-primary-link"><ArrowLeft size={14} /> Back to insights</Link>
                </div>
              </div>
            </div>
          </section>
        ) : (
          <section className="blog-article-wrap">
            <div className="site-container">
              <Link to="/blog" className="blog-back-link"><ArrowLeft size={14} /> All insights</Link>
              <article className="blog-article">
                <header className="blog-article-header">
                  <div className="blog-category"><Tag size={12} /> {post.category || "Field note"}</div>
                  <h1 className="blog-article-title">{post.title}</h1>
                  {post.excerpt && <p className="blog-article-excerpt">{post.excerpt}</p>}
                  <div className="blog-article-meta">
                    <span><UserRound size={14} /> {post.author || "bonaa team"}</span>
                    <span><CalendarDays size={14} /> {formatDate(post.publishDate)}</span>
                    <span><Clock3 size={14} /> {post.readTime || 4} min read</span>
                    <span><Eye size={14} /> {post.views || 0} views</span>
                  </div>
                </header>
                <div className="blog-article-body">{formatContent(post.content || "")}</div>
                <footer className="blog-article-footer">
                  <Link to="/blog" className="blog-primary-link"><ArrowLeft size={14} /> Back to all insights</Link>
                </footer>
              </article>
            </div>
          </section>
        )}
      </main>
      <PublicSiteFooter />
    </div>
  )
}
