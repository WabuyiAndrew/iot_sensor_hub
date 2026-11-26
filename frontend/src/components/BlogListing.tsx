import { useEffect, useState } from "react"
import { Link } from "react-router-dom"
import { motion } from "framer-motion"
import { ArrowRight, BookOpenText, CalendarDays, Clock3, Eye, Star } from "lucide-react"
import { useAuth } from "../contexts/AuthContext"
import { PublicSiteFooter, PublicSiteHeader } from "./PublicSiteChrome"
import SiteLoader from "./SiteLoader"
import "./BlogPages.css"

interface BlogPost {
  _id: string
  title: string
  slug: string
  author?: string
  category?: string
  excerpt?: string
  published: boolean
  featured?: boolean
  publishDate?: string
  views?: number
  readTime?: number
}

const categories = ["Technology", "Tutorial", "Case Study", "Analytics", "News"]

function formatDate(value?: string) {
  const date = value ? new Date(value) : null
  return date && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
    : "Recently"
}

function BlogCard({ post, featured = false }: { post: BlogPost; featured?: boolean }) {
  return (
    <motion.article
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className={`blog-card${featured ? " blog-featured-card" : ""}`}
    >
      <div className="blog-card-topline">
        <span className="blog-category">{post.category || "Field note"}</span>
        {featured && <span className="blog-featured-label"><Star size={13} fill="currentColor" /> Featured</span>}
      </div>
      <h3>{post.title}</h3>
      <p className="blog-card-excerpt">{post.excerpt || "Explore practical ideas for more reliable water operations."}</p>
      <div className="blog-card-meta">
        <span><CalendarDays size={13} /> {formatDate(post.publishDate)}</span>
        <span><Clock3 size={13} /> {post.readTime || 4} min read</span>
        <span><Eye size={13} /> {post.views || 0}</span>
      </div>
      <Link to={`/blog/${post.slug}`} className="blog-card-link">
        Read field note <ArrowRight size={14} />
      </Link>
    </motion.article>
  )
}

export default function BlogListing() {
  const [posts, setPosts] = useState<BlogPost[]>([])
  const [featuredPosts, setFeaturedPosts] = useState<BlogPost[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedCategory, setSelectedCategory] = useState("")
  const { axiosInstance } = useAuth()

  useEffect(() => {
    let active = true
    const params = new URLSearchParams()
    if (selectedCategory) params.set("category", selectedCategory)

    setLoading(true)
    setError(null)
    const featuredRequest = axiosInstance
      .get("/api/blog?featured=true&limit=3")
      .catch((requestError) => {
        console.error("Failed to load featured blog posts:", requestError)
        return null
      })

    Promise.all([
      axiosInstance.get(`/api/blog?${params.toString()}`),
      featuredRequest,
    ])
      .then(([postsResponse, featuredResponse]) => {
        if (!active) return
        setPosts(postsResponse.data.success && Array.isArray(postsResponse.data.data) ? postsResponse.data.data : [])
        setFeaturedPosts(
          featuredResponse?.data.success && Array.isArray(featuredResponse.data.data)
            ? featuredResponse.data.data
            : [],
        )
      })
      .catch((requestError) => {
        console.error("Failed to load blog posts:", requestError)
        if (active) setError("We couldn't load the field notes. Please try again in a moment.")
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [selectedCategory, axiosInstance])

  return (
    <div className="site-page public-blog-page">
      <PublicSiteHeader />
      <main>
        <section className="blog-hero">
          <div className="site-container blog-hero-grid">
            <div>
              <div className="site-kicker"><span /> FIELD NOTES / WATER ASSET OPERATIONS</div>
              <h1>Ideas for <em>better operations.</em></h1>
              <p className="blog-hero-copy">
                Practical perspectives on connected devices, water infrastructure, and the decisions that keep field operations moving.
              </p>
            </div>
            <div className="blog-hero-mark" aria-hidden="true"><BookOpenText /></div>
          </div>
        </section>

        {loading ? (
          <SiteLoader message="Loading field notes..." caption="Gathering the latest ideas from the field." />
        ) : (
          <>
            {!selectedCategory && featuredPosts.length > 0 && (
              <section className="blog-content-section">
                <div className="site-container">
                  <div className="blog-section-heading">
                    <div>
                      <div className="blog-eyebrow">Editor picks</div>
                      <h2>Featured insights</h2>
                    </div>
                  </div>
                  <div className="blog-featured-grid">
                    {featuredPosts.slice(0, 3).map((post) => <BlogCard key={post._id} post={post} featured />)}
                  </div>
                </div>
              </section>
            )}

            <section className="blog-content-section">
              <div className="site-container">
                <div className="blog-section-heading">
                  <div>
                    <div className="blog-eyebrow">From the field</div>
                    <h2>{selectedCategory ? `${selectedCategory} notes` : "Latest insights"}</h2>
                  </div>
                </div>
                <div className="blog-filter-row" aria-label="Filter field notes by category">
                  <button
                    type="button"
                    className={`blog-filter${selectedCategory === "" ? " active" : ""}`}
                    onClick={() => setSelectedCategory("")}
                    aria-pressed={selectedCategory === ""}
                  >
                    All insights
                  </button>
                  {categories.map((category) => (
                    <button
                      type="button"
                      key={category}
                      className={`blog-filter${selectedCategory === category ? " active" : ""}`}
                      onClick={() => setSelectedCategory(category)}
                      aria-pressed={selectedCategory === category}
                    >
                      {category}
                    </button>
                  ))}
                </div>
                {error ? (
                  <div className="blog-empty-state blog-error" role="alert">
                    <div><h2>Field notes are temporarily unavailable</h2><p>{error}</p></div>
                  </div>
                ) : posts.length ? (
                  <div className="blog-post-grid">
                    {posts.map((post) => <BlogCard key={post._id} post={post} />)}
                  </div>
                ) : (
                  <div className="blog-empty-state">
                    <div>
                      <BookOpenText size={28} />
                      <h2>No published notes yet</h2>
                      <p>New ideas and updates from the field will appear here soon.</p>
                    </div>
                  </div>
                )}
              </div>
            </section>
          </>
        )}
      </main>
      <PublicSiteFooter />
    </div>
  )
}
